import { handleAI } from '../server/assistant-handler.mjs';
export async function POST(request) {
  return await handleAI(request, process.env) ?? new Response(null, {status:405});
}
