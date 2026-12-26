
const SUPABASE_URL = "https://bhlyldezqdppkvurycal.supabase.co";

const SUPABASE_PUBLIC_KEY = "sb_publishable_Q8PUiDWDbscU7KlFpIjJRA_OFh_kRg5";

const supabaseClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY)
  : null;
