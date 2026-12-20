const configuredBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

const API_BASE_URL =
  configuredBaseUrl ||
  (import.meta.env.DEV ? 'http://127.0.0.1:8787' : '');

export async function checkBackend() {
  try {
    const response = await fetch(
      `${API_BASE_URL}/api/health`,
      { headers: { Accept: 'application/json' } }
    );

    if (!response.ok) {
      throw new Error("Backend memberikan respons error.");
    }

    return await response.json();

  } catch (error) {
    console.error("API Error:", error);
    throw error;
  }
}
