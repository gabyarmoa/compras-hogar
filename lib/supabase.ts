import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const SB_OK = Boolean(url && key);

export const sb = createClient(url || "http://localhost:54321", key || "sin-configurar", {
  realtime: { params: { eventsPerSecond: 10 } },
});
