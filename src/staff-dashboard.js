import { supabase } from './supabase.js';

const $ = id => document.getElementById(id);
let staff = null;
let categories = [];

function setMessage(id, message, isError = false) {
  const el = $(id);
  el.textContent = message || '';
  el.style.color = isError ? '#ff8790' : '';
}
function youtubeId(value) {
  try {
    const url = new URL(value);
    if (url.hostname.endsWith('youtu.be')) return url.pathname.slice(1).split('/')[0];
    if (url.searchParams.get('v')) return url.searchParams.get('v');
    const parts = url.pathname.split('/').filter(Boolean);
    const marker = parts.findIndex(part => ['embed','live','shorts'].includes(part));
    return marker >= 0 ? parts[marker + 1] : '';
  } catch { return ''; }
}
function statusLabel(status) {
  return ({draft:'Draft',pending_admin:'Admin Review Pending',pending_super_admin:'Super Admin Approval Pending',published:'Published',rejected:'Rejected'})[status] || status;
}
function showPanel(panelId) {
  ['add-panel','queue-panel','mine-panel'].forEach(id => $(id).hidden = id !== panelId);
  document.querySelectorAll('.dash-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.panel === panelId));
}
document.querySelectorAll('.dash-tab').forEach(tab => tab.addEventListener('click', () => showPanel(tab.dataset.panel)));

async function getProfile(user) {
  const { data, error } = await supabase.from('profiles')
    .select('id,display_name,role,active').eq('id', user.id).single();
  if (error) throw error;
  if (!data.active) throw new Error('यह Staff account निष्क्रिय है।');
  return data;
}
async function loadCategories() {
  const { data, error } = await supabase.from('categories')
    .select('id,name,sort_order').eq('active', true).order('sort_order');
  if (error) throw error;
  categories = data || [];
  $('video-category').innerHTML = '<option value="">कैटेगरी चुनें</option>' +
    categories.map(c => '<option value="' + c.id + '">' + c.name.replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch])) + '</option>').join('');
}
function renderVideoRows(container, rows, mode) {
  container.innerHTML = '';
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = mode === 'queue' ? 'अभी कोई वीडियो Approval के लिए लंबित नहीं है।' : 'आपके वीडियो अभी उपलब्ध नहीं हैं।';
    container.appendChild(empty);
    return;
  }
  rows.forEach(video => {
    const item = document.createElement('article');
    item.className = 'video-item';
    const info = document.createElement('div');
    info.className = 'video-info';
    const title = document.createElement('h3');
    title.textContent = video.title;
    const meta = document.createElement('p');
    meta.textContent = (video.categories?.name || 'Category') + ' · ' + video.video_type + ' · ' + new Date(video.created_at).toLocaleString('en-IN');
    const status = document.createElement('span');
    status.className = 'status ' + video.status;
    status.textContent = statusLabel(video.status);
    info.append(title, meta, status);
    const actions = document.createElement('div');
    actions.className = 'video-actions';
    const preview = document.createElement('button');
    preview.className = 'btn btn-outline';
    preview.textContent = 'Open Video';
    preview.addEventListener('click', () => window.open('https://www.youtube.com/watch?v=' + encodeURIComponent(video.youtube_video_id), '_blank', 'noopener'));
    actions.appendChild(preview);
    if (mode === 'queue' && staff.role === 'admin' && video.status === 'pending_admin') {
      actions.append(makeAction('Approve for Super Admin', 'btn btn-primary', () => review(video.id, 'approve')));
      actions.append(makeAction('Reject', 'btn btn-outline', () => review(video.id, 'reject')));
    }
    if (mode === 'queue' && staff.role === 'super_admin' && video.status === 'pending_super_admin') {
      actions.append(makeAction('Publish Now', 'btn btn-primary', () => publish(video.id)));
      actions.append(makeAction('Reject', 'btn btn-outline', () => review(video.id, 'reject')));
    }
    item.append(info, actions);
    container.appendChild(item);
  });
}
function makeAction(label, className, callback) {
  const button = document.createElement('button');
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', callback);
  return button;
}
async function loadQueue() {
  const queue = $('queue-list');
  queue.innerHTML = '<p class="muted">Queue लोड हो रही है…</p>';
  if (staff.role === 'content_writer') {
    queue.innerHTML = '<div class="empty">Content Writer के लिए Approval Queue उपलब्ध नहीं है। अपने वीडियो की स्थिति My Videos में देखें।</div>';
    $('queue-count').textContent = '—';
    return;
  }
  const statuses = staff.role === 'super_admin' ? ['pending_super_admin'] : ['pending_admin'];
  const { data, error } = await supabase.from('videos')
    .select('id,title,description,youtube_video_id,video_type,status,created_at,categories(name)')
    .in('status', statuses).order('created_at');
  if (error) throw error;
  renderVideoRows(queue, data || [], 'queue');
  $('queue-count').textContent = String((data || []).length);
}
async function loadMine() {
  const { data, error } = await supabase.from('videos')
    .select('id,title,description,youtube_video_id,video_type,status,created_at,categories(name)')
    .eq('created_by', staff.id).order('created_at', { ascending: false });
  if (error) throw error;
  renderVideoRows($('mine-list'), data || [], 'mine');
}
async function refreshAll() {
  try { await Promise.all([loadQueue(), loadMine()]); setMessage('global-message','डेटा अपडेट हो गया।'); }
  catch (error) { setMessage('global-message', error.message, true); }
}
async function review(id, decision) {
  const note = decision === 'reject' ? (prompt('Reject करने का कारण लिखें:') || '') : '';
  if (decision === 'reject' && !note.trim()) return;
  const nextStatus = decision === 'approve' ? 'pending_super_admin' : 'rejected';
  const { error } = await supabase.from('videos').update({status:nextStatus}).eq('id',id);
  if (error) { setMessage('global-message',error.message,true); return; }
  const { error: logError } = await supabase.from('approval_events').insert({
    video_id:id,actor_id:staff.id,action:decision === 'approve' ? 'approved_by_admin' : 'rejected',note
  });
  if (logError) setMessage('global-message','Status बदला, लेकिन audit log नहीं लिखा: '+logError.message,true);
  else setMessage('global-message',decision === 'approve' ? 'वीडियो Super Admin के पास भेज दिया गया।' : 'वीडियो Reject कर दिया गया।');
  await refreshAll();
}
async function publish(id) {
  if (!confirm('क्या आप इस वीडियो को Public Baba Mungipa TV ऐप पर Publish करना चाहते हैं?')) return;
  const { error } = await supabase.from('videos').update({status:'published'}).eq('id',id);
  if (error) { setMessage('global-message',error.message,true); return; }
  const { error: logError } = await supabase.from('approval_events').insert({video_id:id,actor_id:staff.id,action:'published'});
  if (logError) setMessage('global-message','Publish हुआ, लेकिन audit log error: '+logError.message,true);
  await refreshAll();
}
$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  setMessage('login-error','');
  const button = event.currentTarget.querySelector('button[type=submit]');
  button.disabled = true; button.textContent = 'Logging in…';
  try {
    const {data,error} = await supabase.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});
    if (error) throw error;
    staff = await getProfile(data.user);
    await enterDashboard();
  } catch (error) {
    await supabase.auth.signOut();
    setMessage('login-error',error.message || 'Login असफल रहा।',true);
  } finally { button.disabled = false; button.textContent = 'Login to Dashboard'; }
});
async function enterDashboard() {
  $('login-panel').hidden = true;
  $('dashboard').hidden = false;
  $('signout').hidden = false;
  $('role-chip').hidden = false;
  $('role-chip').textContent = staff.role.replaceAll('_',' ');
  $('staff-name').textContent = staff.display_name;
  $('staff-role').textContent = staff.role.replaceAll('_',' ');
  if (staff.role === 'content_writer') $('queue-tab').hidden = true;
  await loadCategories();
  await refreshAll();
}
$('signout').addEventListener('click', async () => {
  await supabase.auth.signOut();
  location.reload();
});
$('video-form').addEventListener('submit', async event => {
  event.preventDefault();
  setMessage('video-message','');
  const url = $('video-url').value.trim();
  const id = youtubeId(url);
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
    setMessage('video-message','कृपया सही YouTube video URL डालें।',true); return;
  }
  const payload = {
    title:$('video-title').value.trim(),
    description:$('video-description').value.trim(),
    youtube_url:url,
    youtube_video_id:id,
    category_id:$('video-category').value,
    video_type:$('video-type').value,
    created_by:staff.id,
    updated_by:staff.id,
    status:'draft'
  };
  const button = event.currentTarget.querySelector('button[type=submit]');
  button.disabled = true;
  try {
    const {data,error} = await supabase.from('videos').insert(payload).select().single();
    if (error) throw error;
    setMessage('video-message','Draft सुरक्षित हो गया। अब My Videos से Admin Review के लिए Submit करें।');
    event.currentTarget.reset();
    await loadMine();
    // Writers and admins submit their own draft via a dedicated safe update.
    if (data?.id) {
      const submitTarget = staff.role === 'admin' ? 'pending_super_admin' : 'pending_admin';
      const submitLabel = staff.role === 'admin' ? 'Send to Super Admin' : 'Submit for Admin Review';
      const submitAction = staff.role === 'admin' ? 'approved_by_admin' : 'submitted';
      const submit = makeAction(submitLabel,'btn btn-primary',async()=>{
        const {error:submitError}=await supabase.from('videos').update({status:submitTarget}).eq('id',data.id);
        if(submitError){setMessage('video-message',submitError.message,true);return;}
        const {error:logError}=await supabase.from('approval_events').insert({video_id:data.id,actor_id:staff.id,action:submitAction});
        if(logError){setMessage('video-message','Submitted, but audit log failed: '+logError.message,true);return;}
        setMessage('video-message','वीडियो Admin Review के लिए भेज दिया गया।');
        await refreshAll();
      });
      submit.style.marginTop='10px';
      const mine = $('mine-list');
      const holder=document.createElement('div'); holder.className='empty'; holder.textContent='नया Draft सेव हो गया।';
      holder.appendChild(document.createElement('br')); holder.appendChild(submit); mine.prepend(holder);
    }
  } catch (error) { setMessage('video-message',error.message,true); }
  finally { button.disabled = false; }
});
$('refresh-queue').addEventListener('click',loadQueue);
$('refresh-mine').addEventListener('click',loadMine);

supabase.auth.getSession().then(async ({data,error}) => {
  if (error || !data.session) return;
  try { staff = await getProfile(data.session.user); await enterDashboard(); }
  catch (err) { setMessage('login-error',err.message,true); await supabase.auth.signOut(); }
});
