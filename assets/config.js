// Supabase connection for CareerLedger BD.
// Find both values in your Supabase dashboard: Project Settings -> API
// (or the "Connect" button). Use the Project URL and the anon / publishable key.
// The anon/publishable key is meant to be public; row level security in
// supabase/setup.sql keeps each user's data private.
// NEVER put the service_role / secret key here.
window.CAREERLEDGER_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabaseKey: 'YOUR-ANON-OR-PUBLISHABLE-KEY',
};
