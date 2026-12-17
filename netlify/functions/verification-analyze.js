const {
  extractBearerToken,
  analyzeVerificationAction,
} = require('./lib/verificationCore');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Method not allowed.' }),
    };
  }

  const accessToken = extractBearerToken(event.headers);
  if (!accessToken) {
    return {
      statusCode: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Google sign-in is required.' }),
    };
  }

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return {
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Invalid request payload.' }),
    };
  }

  try {
    const result = await analyzeVerificationAction(accessToken, body);
    return {
      statusCode: result.status,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(result.body),
    };
  } catch (error) {
    console.error('Verification analysis error:', error);
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    return {
      statusCode: status,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error:
          status === 401
            ? 'Your Google session expired. Please sign in again.'
            : error.message || 'Failed to analyze verification documents.',
      }),
    };
  }
};
