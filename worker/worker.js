// Shared voices for «گنجینهٔ سخن»: anyone can add their reading of a poem, and redo or delete their own.
// Storage: Workers KV (free plan). Keys:
//   idx:<piece>          JSON array of {id, name, mime, sync, durMs, date, owner}
//   aud:<piece>:<owner>  the audio bytes
// <owner> is the SHA-256 of a random token kept on the reader's device; sending the token proves ownership.

const MAX_BYTES = 20 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range, X-Meta-Length, X-Token",
  "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
const bad = (msg, status = 400) => json({ error: msg }, status);

async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
const validPiece = (p) => /^[\w-]+\/[\w-]+$/.test(p || "");
const readIdx = async (env, piece) => JSON.parse((await env.VOICES.get("idx:" + piece)) || "[]");

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const piece = url.searchParams.get("piece");

    // list the shared voices of one poem
    if (req.method === "GET" && url.pathname === "/list") {
      if (!validPiece(piece)) return bad("piece");
      const list = await readIdx(env, piece);
      return json(list.map(({ id, name, mime, sync, durMs, date, owner }) => ({ id, name, mime, sync, durMs, date, owner })));
    }

    // audio bytes, with byte ranges (iPhone Safari needs them to play)
    if (req.method === "GET" && url.pathname === "/audio") {
      const owner = url.searchParams.get("owner") || "";
      if (!validPiece(piece) || !/^[0-9a-f]{32}$/.test(owner)) return bad("bad request");
      const { value, metadata } = await env.VOICES.getWithMetadata(`aud:${piece}:${owner}`, "arrayBuffer");
      if (!value) return bad("not found", 404);
      const size = value.byteLength;
      const headers = {
        ...cors,
        "Content-Type": (metadata && metadata.mime) || "audio/mp4",
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=31536000, immutable", // URLs carry ?v=<date>
      };
      const m = (req.headers.get("Range") || "").match(/bytes=(\d*)-(\d*)/);
      if (m && (m[1] || m[2])) {
        let start = m[1] ? Number(m[1]) : size - Number(m[2]);
        let end = m[1] && m[2] ? Number(m[2]) : size - 1;
        start = Math.max(0, start); end = Math.min(size - 1, end);
        if (start > end) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
        return new Response(value.slice(start, end + 1), {
          status: 206,
          headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
        });
      }
      return new Response(value, { headers: { ...headers, "Content-Length": String(size) } });
    }

    // add or replace your own voice for a poem
    if (req.method === "PUT" && url.pathname === "/voice") {
      const token = req.headers.get("X-Token") || "";
      if (!validPiece(piece) || token.length < 16) return bad("bad request");
      // body = <meta JSON, X-Meta-Length bytes> + <audio> (timings of a long poem are too big for a header)
      const all = await req.arrayBuffer();
      const metaLen = Number(req.headers.get("X-Meta-Length")) || 0;
      if (metaLen <= 0 || metaLen >= all.byteLength) return bad("meta");
      let meta;
      try { meta = JSON.parse(new TextDecoder().decode(all.slice(0, metaLen))); } catch (_) { return bad("meta"); }
      const name = String(meta.name || "").trim().slice(0, 40);
      const sync = Array.isArray(meta.sync) ? meta.sync.filter((p) => Array.isArray(p) && p.length === 2).map(([m, t]) => [m | 0, t | 0]) : [];
      if (!name) return bad("name");
      const body = all.slice(metaLen);
      if (!body.byteLength || body.byteLength > MAX_BYTES) return bad("size");
      const mime = (req.headers.get("Content-Type") || "audio/mp4").split(";")[0];
      const owner = await sha256(token);
      const date = Date.now();
      await env.VOICES.put(`aud:${piece}:${owner}`, body, { metadata: { mime } });
      const list = (await readIdx(env, piece)).filter((x) => x.owner !== owner);
      list.push({ id: owner, owner, name, mime, sync, durMs: meta.durMs | 0, date });
      await env.VOICES.put("idx:" + piece, JSON.stringify(list));
      return json({ ok: true, owner, date });
    }

    // delete your own voice
    if (req.method === "DELETE" && url.pathname === "/voice") {
      const token = req.headers.get("X-Token") || "";
      if (!validPiece(piece) || token.length < 16) return bad("bad request");
      const owner = await sha256(token);
      const list = await readIdx(env, piece);
      const rest = list.filter((x) => x.owner !== owner);
      if (rest.length === list.length) return bad("not found", 404);
      await env.VOICES.delete(`aud:${piece}:${owner}`);
      await env.VOICES.put("idx:" + piece, JSON.stringify(rest));
      return json({ ok: true });
    }

    return bad("not found", 404);
  },
};
