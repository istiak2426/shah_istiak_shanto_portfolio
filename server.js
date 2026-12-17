const express = require('express');
const path = require('path');
const { handler: chatHandler } = require('./netlify/functions/chat');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));

let cachedGenAiClient = null;
async function getGenAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (cachedGenAiClient) {
    return cachedGenAiClient;
  }
  const { GoogleGenAI } = await import('@google/genai');
  cachedGenAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedGenAiClient;
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/.exec(authHeader.trim());
  return match ? match[1] : null;
}

function escapeDriveQueryTerm(term) {
  return String(term || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .trim()
    .slice(0, 80);
}

const VALID_DRIVE_FILE_ID = /^[a-zA-Z0-9_-]{5,128}$/;
const MAX_INSPECT_BYTES = 4 * 1024 * 1024;
const VERIFICATION_KEYWORDS = [
  'nid',
  'national',
  'identity',
  'smart card',
  'passport',
  'birth',
  'tin',
  'tax',
  'certificate',
  'transcript',
  'marksheet',
  'degree',
  'bubt',
  'navy',
  'monipur',
  'ssc',
  'hsc',
  'bsc',
  'cv',
  'resume',
  'experience',
  'appointment',
  'offer',
  'clearance',
  'prothom',
  'bdnews',
  'walton',
  'photo',
  'verification',
  'personal',
  'document',
];

function classifyDriveFile(fileName = '') {
  const lower = fileName.toLowerCase();
  if (/(nid|national|smart\s*card|passport|birth|tin|tax|voter|id\s*card)/.test(lower)) {
    return 'identity';
  }
  if (/(certificate|transcript|marksheet|degree|bubt|navy|monipur|ssc|hsc|bsc|university)/.test(lower)) {
    return 'education';
  }
  if (/(experience|appointment|offer|release|noc|prothom|bdnews|walton|employment|salary|payslip)/.test(lower)) {
    return 'employment';
  }
  if (/(resume|cv|photo|portrait|signature)/.test(lower)) {
    return 'profile';
  }
  return 'general';
}

function sanitizeSafeUrl(url) {
  if (typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

async function fetchDriveFilesFromGoogle(accessToken, { q = '', mode = 'verification' } = {}) {
  const searchTerm = escapeDriveQueryTerm(q);
  const clauses = ['trashed = false'];

  if (searchTerm) {
    clauses.push(`name contains '${searchTerm}'`);
  } else if (mode === 'verification') {
    const keywordClauses = VERIFICATION_KEYWORDS.map((kw) => `name contains '${kw}'`);
    clauses.push(`(${keywordClauses.join(' or ')})`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: '60',
    orderBy: 'modifiedTime desc',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
    fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)',
  });

  const driveRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!driveRes.ok) {
    const errText = await driveRes.text();
    const error = new Error(errText || 'Failed to read Google Drive files.');
    error.status = driveRes.status;
    throw error;
  }

  const data = await driveRes.json();
  return (Array.isArray(data.files) ? data.files : []).map((file) => ({
    id: file.id,
    name: file.name || 'Untitled file',
    mimeType: file.mimeType || 'application/octet-stream',
    modifiedTime: file.modifiedTime || null,
    size: file.size ? Number(file.size) : null,
    webViewLink: sanitizeSafeUrl(file.webViewLink),
    category: classifyDriveFile(file.name),
  }));
}

async function fetchDriveFileContentBlock(accessToken, fileId) {
  if (!VALID_DRIVE_FILE_ID.test(fileId)) {
    return null;
  }

  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!metaRes.ok) {
    return null;
  }
  const meta = await metaRes.json();
  const mimeType = meta.mimeType || '';
  const size = Number(meta.size || 0);

  if (size > MAX_INSPECT_BYTES) {
    return {
      type: 'text',
      text: `Selected file "${meta.name}" (${mimeType}) exceeds 4 MB inspection limit; evaluate from filename and metadata.`,
    };
  }

  if (mimeType === 'application/vnd.google-apps.document') {
    const docRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!docRes.ok) return null;
    const textContent = (await docRes.text()).slice(0, 12000);
    return {
      type: 'text',
      text: `Document "${meta.name}" content:\n${textContent}`,
    };
  }

  if (mimeType === 'text/plain' || mimeType === 'text/csv') {
    const txtRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!txtRes.ok) return null;
    const textContent = (await txtRes.text()).slice(0, 12000);
    return {
      type: 'text',
      text: `File "${meta.name}" content:\n${textContent}`,
    };
  }

  if (mimeType.startsWith('image/') && ['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
    const imgRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!imgRes.ok) return null;
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    if (buffer.length > MAX_INSPECT_BYTES) return null;
    return {
      type: 'image',
      mime_type: mimeType,
      data: buffer.toString('base64'),
    };
  }

  if (mimeType === 'application/pdf') {
    const pdfRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!pdfRes.ok) return null;
    const buffer = Buffer.from(await pdfRes.arrayBuffer());
    if (buffer.length > MAX_INSPECT_BYTES) return null;
    return {
      type: 'document',
      mime_type: 'application/pdf',
      data: buffer.toString('base64'),
    };
  }

  return null;
}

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
  const accessToken = extractBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Google sign-in is required to read your Drive files.' });
  }

  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const mode = req.query.mode === 'all' ? 'all' : 'verification';

  try {
    const files = await fetchDriveFilesFromGoogle(accessToken, { q, mode });
    return res.json({ files });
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
  const accessToken = extractBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Google sign-in is required.' });
  }

  try {
    const ai = await getGenAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const body = req.body || {};
    const language = body.language === 'bn' ? 'bn' : 'en';
    const focusGoal = typeof body.focusGoal === 'string' ? body.focusGoal.slice(0, 120) : 'Enterprise HR Onboarding & Personal Verification';
    const selectedFileIds = Array.isArray(body.selectedFileIds)
      ? body.selectedFileIds.filter((id) => typeof id === 'string' && VALID_DRIVE_FILE_ID.test(id)).slice(0, 3)
      : [];

    // Always verify live Drive access & fetch real file inventory from Google
    const verificationFiles = await fetchDriveFilesFromGoogle(accessToken, { mode: 'verification' });
    const recentFiles = await fetchDriveFilesFromGoogle(accessToken, { mode: 'all' });

    const seenIds = new Set();
    const combinedInventory = [];
    for (const file of [...verificationFiles, ...recentFiles]) {
      if (!seenIds.has(file.id)) {
        seenIds.add(file.id);
        combinedInventory.push(file);
      }
      if (combinedInventory.length >= 60) break;
    }

    const attachmentBlocks = [];
    for (const fileId of selectedFileIds) {
      const block = await fetchDriveFileContentBlock(accessToken, fileId);
      if (block) {
        attachmentBlocks.push(block);
      }
    }

    const inventorySummary = combinedInventory.length
      ? combinedInventory
          .map(
            (f) =>
              `- ${f.name} (type: ${f.mimeType}, category: ${f.category}, modified: ${f.modifiedTime || 'unknown'})`
          )
          .join('\n')
      : 'No files were returned from Google Drive.';

    const responseLanguageRule =
      language === 'bn'
        ? 'Write every string value in natural, clear Bengali (বাংলা), keeping proper nouns and standard document acronyms (NID, BUBT, HSC, SSC, e-TIN, PDF) clear.'
        : 'Write every string value in clear, plain English.';

    const systemInstruction = `You are a Personal Verification & Document Readiness Advisor helping Shah Istiak Shanto gather, verify, and organize his personal identity, education, and employment verification documents from Google Drive.

Known verified background from his resume:
- Name: Shah Istiak Shanto (Dhaka, Bangladesh, istiak2426@gmail.com)
- Education: B.Sc. in Computer Science & Engineering at Bangladesh University of Business & Technology (BUBT, 2015-2019); Higher Secondary Certificate at Bangladesh Navy College, Dhaka (2012-2014).
- Experience: Enterprise Application Executive at Prothom Alo (Mar 2024 - Present); Junior Software Engineer at bdnews24.com (Jun 2022 - Feb 2024); IT Intern at Walton Digi-Tech Industries Ltd. (Jan 2022 - Jun 2022).

Core rules:
1. Base "matchedFiles" and "ready" statuses STRICTLY on the real Google Drive file list and inspected file attachments provided. Never pretend a document exists in Drive if it is not in the list.
2. Cover these essential verification buckets for "${focusGoal}":
   - National ID (NID / Smart Card — front & back clear scan)
   - Passport / Birth Certificate & e-TIN / Tax Acknowledgement
   - Academic Certificates & Transcripts (B.Sc. CSE BUBT provisional/main certificate + transcript, HSC & SSC certificates/marksheets)
   - Employment Verification (Prothom Alo ID/employment proof, bdnews24.com release/experience letter, Walton internship certificate)
   - Updated Resume PDF & Formal Passport-Size Photograph
3. If inspected PDFs/images are attached, evaluate their legibility, completeness (e.g., front vs back side of NID, readable seal/signature), and note any gaps honestly.
4. Give practical, numbered, step-by-step instructions the user can follow immediately (scanning, naming conventions, folder layout, attestation tips).
5. ${responseLanguageRule}`;

    const promptText = `Verification purpose: ${focusGoal}
Inspected file count: ${attachmentBlocks.length}

Current Google Drive files found (${combinedInventory.length} total):
${inventorySummary}

Analyze what personal verification documents are already present, what needs closer inspection or re-scanning, what is missing, and provide clear step-by-step instructions.`;

    const input =
      attachmentBlocks.length > 0
        ? [...attachmentBlocks, { type: 'text', text: promptText }]
        : promptText;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: {
              type: 'string',
              description: 'Concise overall verification readiness assessment based on the Drive scan.',
            },
            checklist: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string' },
                  item: { type: 'string' },
                  status: {
                    type: 'string',
                    enum: ['ready', 'needs_attention', 'missing'],
                  },
                  matchedFiles: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  guidance: { type: 'string' },
                },
                required: ['category', 'item', 'status', 'matchedFiles', 'guidance'],
              },
            },
            stepByStepInstructions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  stepTitle: { type: 'string' },
                  action: { type: 'string' },
                },
                required: ['stepTitle', 'action'],
              },
            },
            recommendedFolderStructure: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'summary',
            'checklist',
            'stepByStepInstructions',
            'recommendedFolderStructure',
          ],
        },
      },
    });

    const rawJson = interaction.output_text ? interaction.output_text.trim() : '{}';
    const analysis = JSON.parse(rawJson);
    return res.json({
      analysis,
      inspectedCount: attachmentBlocks.length,
      scannedFileCount: combinedInventory.length,
    });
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
  const accessToken = extractBearerToken(req);
  if (!accessToken) {
    return res.status(401).json({ error: 'Google sign-in is required.' });
  }

  const body = req.body || {};
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 800) : '';
  if (!question) {
    return res.status(400).json({ error: 'Please enter a question.' });
  }

  try {
    const ai = await getGenAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    const language = body.language === 'bn' ? 'bn' : 'en';
    const files = await fetchDriveFilesFromGoogle(accessToken, { mode: 'all' });
    const fileNames = files.slice(0, 50).map((f) => `- ${f.name} (${f.mimeType})`).join('\n');
    const contextNote =
      typeof body.checklistSummary === 'string' ? body.checklistSummary.slice(0, 1500) : '';

    const systemInstruction = `You are a practical Personal Verification Document Advisor for Shah Istiak Shanto. Give concrete, actionable, step-by-step instructions grounded strictly in the user's Google Drive file inventory below. Never fabricate files or document numbers. Keep answers concise and clearly structured. ${
      language === 'bn' ? 'Respond in clear Bengali (বাংলা).' : 'Respond in clear English.'
    }`;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Google Drive files:\n${fileNames || 'None found'}\n\nPrevious readiness summary:\n${contextNote}\n\nUser question: ${question}`,
      system_instruction: systemInstruction,
      store: false,
    });

    return res.json({
      answer: interaction.output_text || 'No response generated.',
    });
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
