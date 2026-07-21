// ==========================================================================
// Orbit Single Page Application Logic
// ==========================================================================

const API_BASE = '/api';

// App State
let token = localStorage.getItem('token') || '';
let currentUser = null;
try {
  currentUser = JSON.parse(localStorage.getItem('user')) || null;
} catch (e) {
  currentUser = null;
}
let currentFeedType = 'explore'; // 'explore' or 'followed'
let currentProfileUsername = '';

// DOM Elements
const authContainer = document.getElementById('auth-container');
const appContainer = document.getElementById('app-container');
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const viewTitle = document.getElementById('view-title');

// View Sections
const views = {
  feed: document.getElementById('view-feed'),
  profile: document.getElementById('view-profile')
};

// Toast Notifications Helper
function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  const iconClass = type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation';
  toast.innerHTML = `
    <i class="fa-solid ${iconClass} toast-icon"></i>
    <span>${message}</span>
  `;
  
  container.appendChild(toast);
  
  // Slide out and remove toast after 3.5s
  setTimeout(() => {
    toast.style.animation = 'toastSlideIn 0.3s ease-in reverse';
    setTimeout(() => {
      if (toast.parentNode) {
        container.removeChild(toast);
      }
    }, 300);
  }, 3500);
}

// Format Date to relative timestamp
function formatRelativeTime(dateString) {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  
  if (diffMs < 0) return 'Just now'; // safety check
  
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;
  
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// API Call Wrapper
async function apiCall(endpoint, options = {}) {
  const headers = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  
  options.headers = {
    ...headers,
    ...options.headers
  };
  
  try {
    const res = await fetch(`${API_BASE}${endpoint}`, options);
    const data = await res.json();
    
    if (!res.ok) {
      throw new Error(data.error || 'Request failed.');
    }
    return data;
  } catch (error) {
    console.error(`API Error for ${endpoint}:`, error);
    showToast(error.message, 'error');
    throw error;
  }
}

// Authenticate Check
async function checkAuth() {
  if (!token) {
    showAuth(true);
    return;
  }
  
  try {
    const data = await apiCall('/auth/me');
    currentUser = data.user;
    localStorage.setItem('user', JSON.stringify(currentUser));
    showAuth(false);
    setupAppUI();
    // Default load explore feed first, or home feed
    loadView('feed');
  } catch (err) {
    // If JWT invalid, clear and force login
    logout();
  }
}

function showAuth(isShown) {
  if (isShown) {
    authContainer.classList.remove('hidden');
    appContainer.classList.add('hidden');
  } else {
    authContainer.classList.add('hidden');
    appContainer.classList.remove('hidden');
  }
}

function logout() {
  token = '';
  currentUser = null;
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  showAuth(true);
  showToast('Logged out successfully.');
}

// Setup User UI Details
function setupAppUI() {
  if (!currentUser) return;
  
  // Update Current User Avatars in all views
  document.querySelectorAll('.user-current-avatar').forEach(img => {
    img.src = currentUser.avatar || 'https://ui-avatars.com/api/?name=' + encodeURIComponent(currentUser.display_name);
  });
  
  // Right Sidebar widget user details
  document.getElementById('widget-my-display-name').textContent = currentUser.display_name;
  document.getElementById('widget-my-username').textContent = `@${currentUser.username}`;
  
  loadSuggestions();
}

// View Controller
function loadView(viewName) {
  // Toggle views
  Object.keys(views).forEach(key => {
    if (key === viewName) {
      views[key].classList.add('active');
    } else {
      views[key].classList.remove('active');
    }
  });
  
  // Toggle nav highlights
  document.querySelectorAll('.nav-menu .nav-item').forEach(item => {
    if (item.getAttribute('data-view') === viewName) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });
  
  // Action per view loading
  if (viewName === 'feed') {
    // Determine title and filter
    if (currentFeedType === 'followed') {
      viewTitle.textContent = 'Home Feed';
      document.getElementById('feed-status-text').textContent = 'Updates from users you follow';
      document.getElementById('nav-feed').classList.add('active');
      document.getElementById('nav-explore').classList.remove('active');
    } else {
      viewTitle.textContent = 'Explore';
      document.getElementById('feed-status-text').textContent = 'Discover posts across Orbit';
      document.getElementById('nav-feed').classList.remove('active');
      document.getElementById('nav-explore').classList.add('active');
    }
    loadPosts(currentFeedType);
  } else if (viewName === 'profile') {
    viewTitle.textContent = `@${currentProfileUsername}'s Profile`;
    loadProfile(currentProfileUsername);
  }
}

// ==========================================================================
// FEED & POSTS MODULE
// ==========================================================================

async function loadPosts(type) {
  currentFeedType = type;
  const container = document.getElementById('posts-container');
  container.innerHTML = `
    <div class="loading-state">
      <i class="fa-solid fa-spinner fa-spin"></i>
      <span>Synchronizing feed...</span>
    </div>
  `;
  
  try {
    const data = await apiCall(`/posts?feed=${type}`);
    renderPosts(data.posts, container);
  } catch (err) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-circle-exclamation" style="color: #ef4444;"></i>
        <span>Failed to load feed posts. Please refresh.</span>
      </div>
    `;
  }
}

function renderPosts(posts, container) {
  if (posts.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="fa-regular fa-folder-open"></i>
        <span>No posts to display. Write a post or follow more creators!</span>
      </div>
    `;
    return;
  }
  
  container.innerHTML = '';
  posts.forEach(post => {
    const card = document.createElement('div');
    card.className = 'post-card';
    card.id = `post-${post.id}`;
    
    const postImageHtml = post.image_url 
      ? `<div class="post-image"><img src="${post.image_url}" alt="Post image" loading="lazy"></div>` 
      : '';
      
    const isLikedClass = post.is_liked ? 'liked' : '';
    const heartIconType = post.is_liked ? 'fa-solid' : 'fa-regular';
    
    card.innerHTML = `
      <div class="post-header">
        <div class="post-author-info" onclick="goToProfile('${post.username}')">
          <img src="${post.avatar}" alt="avatar" class="user-avatar">
          <div class="post-author-meta">
            <span class="post-author-name">${post.display_name}</span>
            <span class="post-author-username">@${post.username}</span>
          </div>
        </div>
        <span class="post-timestamp">${formatRelativeTime(post.created_at)}</span>
      </div>
      
      <p class="post-content">${escapeHTML(post.content)}</p>
      
      ${postImageHtml}
      
      <div class="post-actions">
        <button class="action-btn like-btn ${isLikedClass}" onclick="toggleLike(${post.id})">
          <i class="${heartIconType} fa-heart"></i>
          <span class="like-count">${post.likes_count}</span>
        </button>
        <button class="action-btn comment-btn" onclick="toggleComments(${post.id})">
          <i class="fa-regular fa-comment"></i>
          <span>Comments (${post.comments_count})</span>
        </button>
      </div>
      
      <div class="comments-section hidden" id="comments-section-${post.id}">
        <div class="comments-list" id="comments-list-${post.id}">
          <div class="loading-state"><i class="fa-solid fa-spinner fa-spin"></i></div>
        </div>
        <div class="comment-input-row">
          <img src="${currentUser.avatar}" alt="My Avatar" class="user-avatar user-current-avatar">
          <form class="comment-input-wrapper" onsubmit="submitComment(event, ${post.id})">
            <input type="text" placeholder="Add a comment..." required id="comment-input-${post.id}">
            <button type="submit" class="comment-send-btn"><i class="fa-solid fa-paper-plane"></i></button>
          </form>
        </div>
      </div>
    `;
    
    container.appendChild(card);
  });
}

// Toggle Like Action
async function toggleLike(postId) {
  const btn = document.querySelector(`#post-${postId} .like-btn`);
  const countSpan = btn.querySelector('.like-count');
  const icon = btn.querySelector('i');
  
  // UI Optimistic Update
  const wasLiked = btn.classList.contains('liked');
  btn.classList.toggle('liked');
  
  if (wasLiked) {
    icon.className = 'fa-regular fa-heart';
    countSpan.textContent = parseInt(countSpan.textContent) - 1;
  } else {
    icon.className = 'fa-solid fa-heart';
    countSpan.textContent = parseInt(countSpan.textContent) + 1;
  }
  
  try {
    const data = await apiCall(`/posts/${postId}/like`, { method: 'POST' });
    // Synchronize actual count from response
    countSpan.textContent = data.likes_count;
    if (data.liked) {
      btn.classList.add('liked');
      icon.className = 'fa-solid fa-heart';
    } else {
      btn.classList.remove('liked');
      icon.className = 'fa-regular fa-heart';
    }
  } catch (err) {
    // Revert optimistic updates on failure
    btn.classList.toggle('liked', wasLiked);
    icon.className = wasLiked ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
    countSpan.textContent = parseInt(countSpan.textContent) + (wasLiked ? 1 : -1);
  }
}

// Comments UI Toggle
async function toggleComments(postId) {
  const section = document.getElementById(`comments-section-${postId}`);
  const list = document.getElementById(`comments-list-${postId}`);
  
  const isHidden = section.classList.contains('hidden');
  
  if (isHidden) {
    section.classList.remove('hidden');
    list.innerHTML = '<div class="loading-state"><i class="fa-solid fa-spinner fa-spin"></i></div>';
    
    try {
      const data = await apiCall(`/posts/${postId}/comments`);
      renderComments(postId, data.comments);
    } catch (err) {
      list.innerHTML = '<div class="loading-state">Failed to fetch comments.</div>';
    }
  } else {
    section.classList.add('hidden');
  }
}

function renderComments(postId, comments) {
  const list = document.getElementById(`comments-list-${postId}`);
  if (comments.length === 0) {
    list.innerHTML = '<p class="loading-state" style="font-size: 11px;">No comments yet. Be the first to reply!</p>';
    return;
  }
  
  list.innerHTML = '';
  comments.forEach(comment => {
    const item = document.createElement('div');
    item.className = 'comment-item';
    
    item.innerHTML = `
      <img src="${comment.avatar}" alt="avatar" class="user-avatar" onclick="goToProfile('${comment.username}')">
      <div class="comment-bubble">
        <div class="comment-bubble-header">
          <span class="comment-author-name" onclick="goToProfile('${comment.username}')">${comment.display_name}</span>
          <span class="comment-time">${formatRelativeTime(comment.created_at)}</span>
        </div>
        <p class="comment-text">${escapeHTML(comment.content)}</p>
      </div>
    `;
    
    list.appendChild(item);
  });
  
  // Auto Scroll comment box to bottom
  list.scrollTop = list.scrollHeight;
}

// Submit a Comment
async function submitComment(event, postId) {
  event.preventDefault();
  const input = document.getElementById(`comment-input-${postId}`);
  const content = input.value.trim();
  if (!content) return;
  
  input.value = '';
  
  try {
    const data = await apiCall(`/posts/${postId}/comments`, {
      method: 'POST',
      body: { content }
    });
    
    // Refresh post comments
    const listData = await apiCall(`/posts/${postId}/comments`);
    renderComments(postId, listData.comments);
    
    // Update count in post button
    const commentBtnSpan = document.querySelector(`#post-${postId} .comment-btn span`);
    commentBtnSpan.textContent = `Comments (${listData.comments.length})`;
    showToast('Comment added!');
  } catch (err) {
    // Error notification handled by apiCall
  }
}

// Create Post Submission Handler
async function createPost(content, imageFile) {
  const formData = new FormData();
  formData.append('content', content);
  if (imageFile) {
    formData.append('image', imageFile);
  }
  
  try {
    await apiCall('/posts', {
      method: 'POST',
      body: formData
    });
    showToast('Post shared with the orbit!');
    
    // Reset inputs, previews, close modals
    closeAllModals();
    clearPostFormFields();
    
    // Refresh feeds
    loadPosts(currentFeedType);
    
    // If user is viewing their own profile, refresh it too
    if (views.profile.classList.contains('active') && currentProfileUsername === currentUser.username) {
      loadProfile(currentUser.username);
    }
  } catch (err) {
    // errors already caught
  }
}

// ==========================================================================
// PROFILES & USER ACTIONS MODULE
// ==========================================================================

async function loadProfile(username) {
  currentProfileUsername = username;
  const postsContainer = document.getElementById('profile-posts-container');
  postsContainer.innerHTML = `<div class="loading-state"><i class="fa-solid fa-spinner fa-spin"></i><span>Analyzing profile...</span></div>`;
  
  try {
    const data = await apiCall(`/users/${username}`);
    const profile = data.user;
    
    // Render profile details
    document.getElementById('profile-avatar').src = profile.avatar;
    document.getElementById('profile-display-name').textContent = profile.display_name;
    document.getElementById('profile-username').textContent = `@${profile.username}`;
    document.getElementById('profile-bio').textContent = profile.bio || "No biography provided yet.";
    document.getElementById('profile-posts-count').textContent = profile.posts_count;
    document.getElementById('profile-followers-count').textContent = profile.followers_count;
    document.getElementById('profile-following-count').textContent = profile.following_count;
    
    // Action buttons inside profile header
    const actionsWrapper = document.getElementById('profile-actions-container');
    actionsWrapper.innerHTML = '';
    
    if (profile.username === currentUser.username) {
      // My profile -> show Edit Profile
      const editBtn = document.createElement('button');
      editBtn.className = 'btn-secondary';
      editBtn.innerHTML = '<i class="fa-regular fa-pen-to-square"></i> Edit Profile';
      editBtn.onclick = openEditProfileModal;
      actionsWrapper.appendChild(editBtn);
    } else {
      // Another user -> show Follow/Unfollow
      const followBtn = document.createElement('button');
      followBtn.className = profile.is_following ? 'btn-secondary' : 'btn-primary';
      followBtn.innerHTML = profile.is_following 
        ? '<i class="fa-solid fa-user-minus"></i> Unfollow' 
        : '<i class="fa-solid fa-user-plus"></i> Follow';
      followBtn.onclick = () => toggleFollow(profile.username);
      actionsWrapper.appendChild(followBtn);
    }
    
    // Render profile posts
    renderPosts(data.posts, postsContainer);
  } catch (err) {
    postsContainer.innerHTML = '<div class="empty-state">Failed to load user profile.</div>';
  }
}

async function toggleFollow(username) {
  try {
    const data = await apiCall(`/users/${username}/follow`, { method: 'POST' });
    showToast(data.following ? `Following @${username}` : `Unfollowed @${username}`);
    
    // Reload Profile to sync count
    if (views.profile.classList.contains('active') && currentProfileUsername === username) {
      loadProfile(username);
    }
    
    // Reload suggestions and feeds
    loadSuggestions();
    if (currentFeedType === 'followed') {
      loadPosts('followed');
    }
  } catch (err) {}
}

async function loadSuggestions() {
  const container = document.getElementById('suggestions-container');
  
  try {
    const data = await apiCall('/users/suggestions');
    if (data.suggestions.length === 0) {
      container.innerHTML = '<p class="loading-state" style="font-size: 11px;">You are connected with everyone!</p>';
      return;
    }
    
    container.innerHTML = '';
    data.suggestions.forEach(user => {
      const row = document.createElement('div');
      row.className = 'suggestion-item';
      
      row.innerHTML = `
        <div class="suggestion-user-info" onclick="goToProfile('${user.username}')">
          <img src="${user.avatar}" alt="avatar" class="user-avatar">
          <div class="suggestion-user-details">
            <h4>${user.display_name}</h4>
            <span>@${user.username}</span>
          </div>
        </div>
        <button class="follow-btn-sm" onclick="toggleFollow('${user.username}')">Follow</button>
      `;
      container.appendChild(row);
    });
  } catch (err) {
    container.innerHTML = '<p class="loading-state">Suggestions unavailable</p>';
  }
}

async function updateProfile(displayName, bio, avatarFile) {
  const formData = new FormData();
  formData.append('display_name', displayName);
  formData.append('bio', bio);
  if (avatarFile) {
    formData.append('avatar', avatarFile);
  }
  
  try {
    const data = await apiCall('/users/profile', {
      method: 'PUT',
      body: formData
    });
    
    currentUser = data.user;
    localStorage.setItem('user', JSON.stringify(currentUser));
    setupAppUI();
    closeAllModals();
    showToast('Profile updated!');
    
    // Reload current profile page
    if (views.profile.classList.contains('active') && currentProfileUsername === currentUser.username) {
      loadProfile(currentUser.username);
    }
  } catch (err) {}
}

// Navigation Helper
window.goToProfile = function(username) {
  currentProfileUsername = username;
  loadView('profile');
};

// Escape HTML for security
function escapeHTML(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}

// ==========================================================================
// MODAL CONTROLS & FORMS
// ==========================================================================

const createPostModal = document.getElementById('create-post-modal');
const editProfileModal = document.getElementById('edit-profile-modal');

function closeAllModals() {
  createPostModal.classList.remove('active');
  editProfileModal.classList.remove('active');
}

function clearPostFormFields() {
  document.getElementById('modal-post-content').value = '';
  document.getElementById('modal-post-file').value = '';
  document.getElementById('modal-post-preview').classList.add('hidden');
  
  document.getElementById('quick-post-content').value = '';
  document.getElementById('quick-post-file').value = '';
  document.getElementById('quick-post-preview').classList.add('hidden');
}

// Modal Form: Post Creation Previews
function handleImagePreview(fileInput, previewContainerId, previewImgId) {
  const file = fileInput.files[0];
  const container = document.getElementById(previewContainerId);
  const img = document.getElementById(previewImgId);
  
  if (file) {
    const reader = new FileReader();
    reader.onload = function(e) {
      img.src = e.target.result;
      container.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
  }
}

// Event Listeners setup
document.addEventListener('DOMContentLoaded', () => {
  // Check auth immediately
  checkAuth();
  
  // Navigation Routing
  document.getElementById('nav-feed').addEventListener('click', (e) => {
    e.preventDefault();
    currentFeedType = 'followed';
    loadView('feed');
  });
  
  document.getElementById('nav-explore').addEventListener('click', (e) => {
    e.preventDefault();
    currentFeedType = 'explore';
    loadView('feed');
  });
  
  document.getElementById('nav-profile').addEventListener('click', (e) => {
    e.preventDefault();
    goToProfile(currentUser.username);
  });
  
  document.getElementById('nav-logout').addEventListener('click', (e) => {
    e.preventDefault();
    logout();
  });
  
  document.getElementById('refresh-feed-btn').addEventListener('click', () => {
    loadPosts(currentFeedType);
  });

  // Sharebox - Quick Post Submit
  document.getElementById('quick-post-submit').addEventListener('click', () => {
    const content = document.getElementById('quick-post-content').value.trim();
    const fileInput = document.getElementById('quick-post-file');
    const file = fileInput.files[0];
    
    if (!content) {
      showToast('Please type some content first!', 'error');
      return;
    }
    createPost(content, file);
  });
  
  document.getElementById('quick-post-file').addEventListener('change', function() {
    handleImagePreview(this, 'quick-post-preview', 'quick-post-preview-img');
  });
  
  document.getElementById('quick-post-preview-remove').addEventListener('click', () => {
    document.getElementById('quick-post-file').value = '';
    document.getElementById('quick-post-preview').classList.add('hidden');
  });

  // Modal - Create Post
  document.getElementById('nav-create-btn').addEventListener('click', (e) => {
    e.preventDefault();
    createPostModal.classList.add('active');
  });
  
  document.getElementById('modal-close-create').addEventListener('click', closeAllModals);
  document.getElementById('modal-cancel-create').addEventListener('click', closeAllModals);
  
  document.getElementById('modal-post-file').addEventListener('change', function() {
    handleImagePreview(this, 'modal-post-preview', 'modal-post-preview-img');
  });
  
  document.getElementById('modal-post-preview-remove').addEventListener('click', () => {
    document.getElementById('modal-post-file').value = '';
    document.getElementById('modal-post-preview').classList.add('hidden');
  });
  
  document.getElementById('modal-post-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const content = document.getElementById('modal-post-content').value.trim();
    const fileInput = document.getElementById('modal-post-file');
    const file = fileInput.files[0];
    createPost(content, file);
  });

  // Modal - Edit Profile
  window.openEditProfileModal = function() {
    document.getElementById('edit-display-name').value = currentUser.display_name;
    document.getElementById('edit-bio').value = currentUser.bio || '';
    document.getElementById('edit-avatar-preview').src = currentUser.avatar;
    document.getElementById('edit-profile-avatar-file').value = '';
    editProfileModal.classList.add('active');
  };
  
  document.getElementById('modal-close-edit').addEventListener('click', closeAllModals);
  document.getElementById('modal-cancel-edit').addEventListener('click', closeAllModals);
  
  document.getElementById('edit-profile-avatar-file').addEventListener('change', function() {
    handleImagePreview(this, 'edit-profile-avatar-file', 'edit-avatar-preview');
  });
  
  document.getElementById('modal-profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const displayName = document.getElementById('edit-display-name').value.trim();
    const bio = document.getElementById('edit-bio').value.trim();
    const fileInput = document.getElementById('edit-profile-avatar-file');
    const file = fileInput.files[0];
    
    updateProfile(displayName, bio, file);
  });

  // Auth switching forms
  document.getElementById('switch-to-signup').addEventListener('click', () => {
    loginForm.classList.remove('active');
    signupForm.classList.add('active');
    document.getElementById('auth-subtitle').textContent = 'Join Orbit and connect with the community';
  });
  
  document.getElementById('switch-to-login').addEventListener('click', () => {
    signupForm.classList.remove('active');
    loginForm.classList.add('active');
    document.getElementById('auth-subtitle').textContent = "Discover what's happening around the universe";
  });

  // Auth submissions
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    
    try {
      const data = await apiCall('/auth/login', {
        method: 'POST',
        body: { username, password }
      });
      
      token = data.token;
      currentUser = data.user;
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(currentUser));
      
      showAuth(false);
      setupAppUI();
      loadView('feed');
      showToast(`Welcome back, ${currentUser.display_name}!`);
      
      // Clear fields
      document.getElementById('login-username').value = '';
      document.getElementById('login-password').value = '';
    } catch (err) {}
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('signup-username').value.trim();
    const display_name = document.getElementById('signup-display-name').value.trim();
    const password = document.getElementById('signup-password').value;
    
    try {
      const data = await apiCall('/auth/register', {
        method: 'POST',
        body: { username, display_name, password }
      });
      
      token = data.token;
      currentUser = data.user;
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(currentUser));
      
      showAuth(false);
      setupAppUI();
      loadView('feed');
      showToast(`Account created! Welcome to Orbit, ${currentUser.display_name}!`);
      
      // Clear fields
      document.getElementById('signup-username').value = '';
      document.getElementById('signup-display-name').value = '';
      document.getElementById('signup-password').value = '';
    } catch (err) {}
  });

  // Global click to close modals when overlay is clicked
  window.addEventListener('click', (e) => {
    if (e.target === createPostModal || e.target === editProfileModal) {
      closeAllModals();
    }
  });
});
