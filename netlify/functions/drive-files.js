const {
  extractBearerToken,
  listDriveFilesAction,
} = require('./lib/verificationCore');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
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
      body: JSON.stringify({ error: 'Google sign-in is required to read your Drive files.' }),
    };
  }

  const query = event.queryStringParameters || {};
  const q = typeof query.q === 'string' ? query.q : '';
  const mode = query.mode === 'all' ? 'all' : 'verification';

  try {
    const result = await listDriveFilesAction(accessToken, { q, mode });
    return {
      statusCode: result.status,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(result.body),
    };
  } catch (error) {
    const status = error.status === 401 || error.status === 403 ? error.status : 502;
    return {
      statusCode: status,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error:
          status === 401
            ? 'Your Google session expired. Please sign in again to refresh Drive access.'
            : 'Unable to fetch files from Google Drive.',
      }),
    };
  }
};
