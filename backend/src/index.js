import { parseReceiptText } from "../../shared/receipt-parser.js";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173"
];

const MAX_OCR_TEXT_LENGTH = 20000;
const MAX_REQUEST_BYTES = 64 * 1024;

const BASE_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store"
};

function getAllowedOrigins(env) {
  const configured = String(env?.ALLOWED_ORIGINS || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);

  return configured.length ? configured : DEFAULT_ALLOWED_ORIGINS;
}

function buildCorsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowedOrigins = getAllowedOrigins(env);
  const isSameOrigin = Boolean(origin) && origin === new URL(request.url).origin;
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };

  if (origin && (isSameOrigin || allowedOrigins.includes(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return {
    headers,
    origin,
    isAllowedOrigin: !origin || isSameOrigin || allowedOrigins.includes(origin)
  };
}

function json(data, status, corsHeaders) {
  return Response.json(data, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...BASE_SECURITY_HEADERS,
      ...corsHeaders
    }
  });
}

async function readJsonBody(request) {
  const contentType = String(request.headers.get("Content-Type") || "").toLowerCase();

  if (!contentType.includes("application/json")) {
    return { error: "Request body harus berupa JSON." };
  }

  const declaredLength = Number(request.headers.get("Content-Length"));

  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    return {
      error: `Request body terlalu besar (maksimal ${MAX_REQUEST_BYTES} byte).`,
      status: 413
    };
  }

  try {
    const raw = await request.text();

    if (raw.length > MAX_REQUEST_BYTES) {
      return {
        error: `Request body terlalu besar (maksimal ${MAX_REQUEST_BYTES} byte).`,
        status: 413
      };
    }

    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { error: "Request body JSON tidak valid." };
    }
    return { value };
  } catch {
    return { error: "Request body JSON tidak valid." };
  }
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const { headers: corsHeaders, origin, isAllowedOrigin } = buildCorsHeaders(request, env);

    if (request.method === "OPTIONS") {
      if (origin && !isAllowedOrigin) {
        return new Response(null, { status: 403, headers: corsHeaders });
      }

      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    if (origin && !isAllowedOrigin) {
      return json(
        {
          success: false,
          message: "Origin tidak diizinkan."
        },
        403,
        corsHeaders
      );
    }

    if (url.pathname === "/") {
      if (request.method !== "GET") {
        return json({ success: false, message: "Method not allowed." }, 405, corsHeaders);
      }

      return json(
        {
          success: true,
          application: "PatungIn",
          message: "Welcome to PatungIn API!"
        },
        200,
        corsHeaders
      );
    }

    if (url.pathname === "/api/health") {
      if (request.method !== "GET") {
        return json({ success: false, message: "Method not allowed." }, 405, corsHeaders);
      }

      return json(
        {
          success: true,
          application: "PatungIn",
          message: "Backend is running!"
        },
        200,
        corsHeaders
      );
    }

    if (url.pathname === "/api/receipt/parse") {
      if (request.method !== "POST") {
        return json({ success: false, message: "Method not allowed." }, 405, corsHeaders);
      }

      const body = await readJsonBody(request);
      if (body.error) {
        return json({ success: false, message: body.error }, body.status || 400, corsHeaders);
      }

      const text = typeof body.value.text === "string" ? body.value.text : "";
      const ocr = body.value.ocr && typeof body.value.ocr === "object" && !Array.isArray(body.value.ocr)
        ? body.value.ocr
        : {};

      if (!text.trim()) {
        return json(
          { success: false, message: "Teks OCR kosong. Kirim teks struk yang akan diparsing." },
          400,
          corsHeaders
        );
      }

      if (text.length > MAX_OCR_TEXT_LENGTH) {
        return json(
          { success: false, message: `Teks OCR terlalu panjang (maksimal ${MAX_OCR_TEXT_LENGTH} karakter).` },
          413,
          corsHeaders
        );
      }

      const receipt = parseReceiptText(text, { ocr });

      return json(
        {
          success: true,
          receipt
        },
        200,
        corsHeaders
      );
    }

    return json(
      {
        success: false,
        message: "Endpoint not found"
      },
      404,
      corsHeaders
    );
  }
};
