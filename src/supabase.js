import { createClient } from '@supabase/supabase-js';

// These are public client-side values. Never add a service-role or secret key here.
export const supabase = createClient(
  'https://menvcolbtzjimjxzlmzl.supabase.co',
  'sb_publishable_Qft1lH3NoYzNRhcaAHMIVg_Q8Chxvoo'
);

export async function getPublishedVideos(categoryName = null) {
  let query = supabase
    .from('videos')
    .select('id,title,description,youtube_url,youtube_video_id,video_type,featured,published_at,categories!inner(name,slug)')
    .eq('status', 'published')
    .order('published_at', { ascending: false });
  if (categoryName) query = query.eq('categories.name', categoryName);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function getActiveCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id,name,slug,sort_order')
    .eq('active', true)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function signInStaff(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const { data: profile, error: profileError } = await supabase
    .from('profiles').select('id,display_name,role,active').eq('id', data.user.id).single();
  if (profileError) throw profileError;
  if (!profile.active) throw new Error('यह Staff account निष्क्रिय है।');
  return { user: data.user, profile };
}

export async function signOutStaff() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
