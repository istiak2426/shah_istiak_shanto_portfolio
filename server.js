const express = require('express');
const path = require('path');
const { handler: chatHandler } = require('./netlify/functions/chat');
const {
  extractBearerToken,
  listDriveFilesAction,
  analyzeVerificationAction,
  askVerificationAction,
} = require('./netlify/functions/lib/verificationCore');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));

// Serve the migrated Netlify chat function at its existing frontend endpoint
app.post('/.netlify/functions/chat', async (req, res) => {
  try {
    const result = await chatHandler({
      httpMethod: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body || {}),
    });

    const statusCode = result.statusCode || 200;
    let payload = {};
    try {
      payload = typeof result.body === 'string' ? JSON.parse(result.body) : result.body;
    } catch {
      payload = { reply: String(result.body || '') };
    }

    res.status(statusCode).json(payload);
  } catch (error) {
    console.error('Chat endpoint error:', error);
    res.status(500).json({ reply: 'AI server error.' });
  }
});

// List user's Google Drive files (uses client-provided OAuth Bearer token)
app.get('/api/drive/files', async (req, res) => {
  const accessToken = extractBearerToken(req.headers);
  if (!accessToken) {
    return res.status(401).json({ error: 'Google sign-in is required to read your Drive files.' });
  }

  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const mode = req.query.mode === 'all' ? 'all' : 'verification';

  try {
    const result = await listDriveFilesAction(accessToken, { q, mode });
    return res.status(result.status).json(result.body);
  } catch (error) {
    const status = error.status === 401 || error.status === 403 ? error.status : 502;
    return res.status(status).json({
      error:
        status === 401
          ? 'Your Google session expired. Please sign in again to refresh Drive access.'
          : 'Unable to fetch files from Google Drive.',
    });
  }
});

// Analyze gathered Drive verification docs using Gemini Interactions API
app.post('/api/verification/analyze', async (req, res) => {
  const accessToken = extractBearerToken(req.headers);
  if (!accessToken) {
    return res.status(401).json({ error: 'Google sign-in is required.' });
  }

  try {
    const result = await analyzeVerificationAction(accessToken, req.body || {});
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Verification analysis error:', error);
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    return res.status(status).json({
      error:
        status === 401
          ? 'Your Google session expired. Please sign in again.'
          : error.message || 'Failed to analyze verification documents.',
    });
  }
});

// Follow-up verification Q&A grounded on real Drive files
app.post('/api/verification/ask', async (req, res) => {
  const accessToken = extractBearerToken(req.headers);
  if (!accessToken) {
    return res.status(401).json({ error: 'Google sign-in is required.' });
  }

  try {
    const result = await askVerificationAction(accessToken, req.body || {});
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Verification ask error:', error);
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    return res.status(status).json({
      error:
        status === 401
          ? 'Your Google session expired. Please sign in again.'
          : error.message || 'Failed to answer your question.',
    });
  }
});

const buildDir = path.join(__dirname, 'build');
app.use(express.static(buildDir));

app.use((req, res) => {
  res.sendFile(path.join(buildDir, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
