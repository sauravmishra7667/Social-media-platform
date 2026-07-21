const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { query } = require('../db');
const { authMiddleware, JWT_SECRET } = require('../middleware/auth');
const jwt = require('jsonwebtoken');

const router = express.Router();

// Multer storage configuration for avatars
const uploadDir = path.join(__dirname, '../public/uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'avatar-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 2 * 1024 * 1024 } // 2MB limit for avatars
});

// Helper to optionally parse JWT token
function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.userId = decoded.id;
    } catch (err) {
      // Ignore token verification errors for optional auth
    }
  }
  next();
}

// Get suggested users to follow
router.get('/suggestions', authMiddleware, async (req, res) => {
  const userId = req.user.id;

  try {
    // Select users who are not the logged-in user AND not already followed by them
    const suggestions = await query.all(
      `
      SELECT id, username, display_name, avatar, bio
      FROM users
      WHERE id != ?
        AND id NOT IN (SELECT following_id FROM follows WHERE follower_id = ?)
      ORDER BY RANDOM()
      LIMIT 5
    `,
      [userId, userId]
    );

    res.json({ suggestions });
  } catch (error) {
    console.error('Fetch suggestions error:', error);
    res.status(500).json({ error: 'Failed to fetch suggested users.' });
  }
});

// Update Profile
router.put('/profile', authMiddleware, upload.single('avatar'), async (req, res) => {
  const userId = req.user.id;
  const { display_name, bio } = req.body;

  if (display_name && display_name.trim() === '') {
    return res.status(400).json({ error: 'Display name cannot be empty.' });
  }

  try {
    let avatarUrl = null;
    if (req.file) {
      avatarUrl = `/uploads/${req.file.filename}`;
    }

    let sql = 'UPDATE users SET';
    const params = [];

    if (display_name) {
      sql += ' display_name = ?,';
      params.push(display_name.trim());
    }

    if (bio !== undefined) {
      sql += ' bio = ?,';
      params.push(bio.trim());
    }

    if (avatarUrl) {
      sql += ' avatar = ?,';
      params.push(avatarUrl);
    }

    // Remove trailing comma
    sql = sql.slice(0, -1);
    sql += ' WHERE id = ?';
    params.push(userId);

    if (params.length > 1) { // checking if there is anything to update besides the ID
      await query.run(sql, params);
    }

    const updatedUser = await query.get(
      'SELECT id, username, display_name, bio, avatar, created_at FROM users WHERE id = ?',
      [userId]
    );

    res.json({ user: updatedUser });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// Get user profile details by username
router.get('/:username', optionalAuth, async (req, res) => {
  const targetUsername = req.params.username.trim().toLowerCase();
  const currentUserId = req.userId || -1;

  try {
    // Fetch profile user
    const profileUser = await query.get(
      'SELECT id, username, display_name, bio, avatar, created_at FROM users WHERE username = ?',
      [targetUsername]
    );

    if (!profileUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // Get statistics
    const postsCount = await query.get('SELECT COUNT(*) AS count FROM posts WHERE user_id = ?', [profileUser.id]);
    const followersCount = await query.get('SELECT COUNT(*) AS count FROM follows WHERE following_id = ?', [profileUser.id]);
    const followingCount = await query.get('SELECT COUNT(*) AS count FROM follows WHERE follower_id = ?', [profileUser.id]);

    // Check if following
    let isFollowing = false;
    if (currentUserId > 0 && currentUserId !== profileUser.id) {
      const follow = await query.get(
        'SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?',
        [currentUserId, profileUser.id]
      );
      isFollowing = !!follow;
    }

    // Fetch user's posts
    const posts = await query.all(
      `
      SELECT 
        p.id, p.content, p.image_url, p.created_at, p.user_id,
        u.username, u.display_name, u.avatar,
        (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes_count,
        (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments_count,
        (CASE WHEN ? > 0 THEN EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = ?) ELSE 0 END) AS is_liked
      FROM posts p
      JOIN users u ON p.user_id = u.id
      WHERE p.user_id = ?
      ORDER BY p.created_at DESC
    `,
      [currentUserId, currentUserId, profileUser.id]
    );

    const formattedPosts = posts.map(post => ({
      ...post,
      is_liked: !!post.is_liked
    }));

    res.json({
      user: {
        ...profileUser,
        posts_count: postsCount.count,
        followers_count: followersCount.count,
        following_count: followingCount.count,
        is_following: isFollowing
      },
      posts: formattedPosts
    });
  } catch (error) {
    console.error('Fetch profile error:', error);
    res.status(500).json({ error: 'Failed to fetch user profile.' });
  }
});

// Follow/Unfollow user
router.post('/:username/follow', authMiddleware, async (req, res) => {
  const targetUsername = req.params.username.trim().toLowerCase();
  const currentUserId = req.user.id;

  try {
    const targetUser = await query.get('SELECT id FROM users WHERE username = ?', [targetUsername]);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (targetUser.id === currentUserId) {
      return res.status(400).json({ error: 'You cannot follow yourself.' });
    }

    // Check if already following
    const follow = await query.get(
      'SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?',
      [currentUserId, targetUser.id]
    );

    let isFollowing = false;
    if (follow) {
      // Unfollow
      await query.run(
        'DELETE FROM follows WHERE follower_id = ? AND following_id = ?',
        [currentUserId, targetUser.id]
      );
    } else {
      // Follow
      await query.run(
        'INSERT INTO follows (follower_id, following_id) VALUES (?, ?)',
        [currentUserId, targetUser.id]
      );
      isFollowing = true;
    }

    res.json({ following: isFollowing });
  } catch (error) {
    console.error('Toggle follow error:', error);
    res.status(500).json({ error: 'Failed to toggle follow status.' });
  }
});

module.exports = router;
