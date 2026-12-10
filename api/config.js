module.exports = function handler(req, res) {
  const supabaseUrl = process.env.SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    return res.status(404).json({
      error: "Environment variables SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY belum diatur."
    });
  }

  return res.status(200).json({
    supabaseUrl,
    supabaseKey
  });
};