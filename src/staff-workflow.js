import { supabase } from './supabase.js';

async function currentStaff() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!user) throw new Error('पहले Staff login करें।');
  const { data: profile, error: profileError } = await supabase
    .from('profiles').select('id,display_name,role,active').eq('id', user.id).single();
  if (profileError) throw profileError;
  if (!profile.active) throw new Error('Staff account निष्क्रिय है।');
  return profile;
}

export async function saveVideoDraft(video) {
  const staff = await currentStaff();
  const payload = {
    title: video.title,
    description: video.description || '',
    youtube_url: video.youtube_url,
    youtube_video_id: video.youtube_video_id,
    category_id: video.category_id,
    video_type: video.video_type || 'normal',
    featured: Boolean(video.featured),
    created_by: staff.id,
    updated_by: staff.id,
    status: 'draft'
  };
  const { data, error } = await supabase.from('videos').insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function submitVideoForAdmin(videoId) {
  const staff = await currentStaff();
  const { error } = await supabase.from('videos').update({ status: 'pending_admin' })
    .eq('id', videoId);
  if (error) throw error;
  const { error: logError } = await supabase.from('approval_events').insert({
    video_id: videoId, actor_id: staff.id, action: 'submitted'
  });
  if (logError) throw logError;
}

export async function adminReviewVideo(videoId, decision, note = '') {
  const staff = await currentStaff();
  if (staff.role !== 'admin' && staff.role !== 'super_admin') {
    throw new Error('केवल Admin इस चरण की समीक्षा कर सकता है।');
  }
  const nextStatus = decision === 'approve' ? 'pending_super_admin' : 'rejected';
  const { error } = await supabase.from('videos').update({ status: nextStatus }).eq('id', videoId);
  if (error) throw error;
  const { error: logError } = await supabase.from('approval_events').insert({
    video_id: videoId, actor_id: staff.id,
    action: decision === 'approve' ? 'approved_by_admin' : 'rejected', note
  });
  if (logError) throw logError;
}

export async function superAdminPublishVideo(videoId) {
  const staff = await currentStaff();
  if (staff.role !== 'super_admin') throw new Error('Final publish केवल Super Admin कर सकता है।');
  const { error } = await supabase.from('videos').update({ status: 'published' })
    .eq('id', videoId);
  if (error) throw error;
  const { error: logError } = await supabase.from('approval_events').insert({
    video_id: videoId, actor_id: staff.id, action: 'published'
  });
  if (logError) throw logError;
}

export async function getStaffReviewQueue() {
  const staff = await currentStaff();
  if (staff.role === 'content_writer') throw new Error('आपको Review Queue की अनुमति नहीं है।');
  const statuses = staff.role === 'super_admin'
    ? ['pending_super_admin', 'pending_admin']
    : ['pending_admin'];
  const { data, error } = await supabase.from('videos')
    .select('id,title,description,youtube_url,youtube_video_id,status,created_at,categories(name)')
    .in('status', statuses).order('created_at', { ascending: true });
  if (error) throw error;
  return data ?? [];
}
