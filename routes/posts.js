const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { query } = require('../db');
const { authMiddleware } = require('../middleware/auth');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

// Multer storage configuration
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
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Helper to optionally parse JWT token for GET requests (for feed personalization)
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

// Get posts (explore feed or followed feed)
router.get('/', optionalAuth, async (req, res) => {
  const feedType = req.query.feed || 'explore';
  const currentUserId = req.userId || -1;

  try {
    let sql = `
      SELECT 
        p.id, p.content, p.image_url, p.created_at, p.user_id,
        u.username, u.display_name, u.avatar,
        (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes_count,
        (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments_count,
        (CASE WHEN ? > 0 THEN EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = ?) ELSE 0 END) AS is_liked
      FROM posts p
      JOIN users u ON p.user_id = u.id
    `;

    const params = [currentUserId, currentUserId];

    if (feedType === 'followed' && currentUserId > 0) {
      sql += `
        WHERE p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?) OR p.user_id = ?
      `;
      params.push(currentUserId, currentUserId);
    }

    sql += ` ORDER BY p.created_at DESC`;

    const posts = await query.all(sql, params);

    // Convert SQL is_liked integers to booleans
    const formattedPosts = posts.map(post => ({
      ...post,
      is_liked: !!post.is_liked
    }));

    res.json({ posts: formattedPosts });
  } catch (error) {
    console.error('Fetch posts error:', error);
    res.status(500).json({ error: 'Failed to fetch posts.' });
  }
});

// Create post
router.post('/', authMiddleware, upload.single('image'), async (req, res) => {
  const { content } = req.body;

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Post content cannot be empty.' });
  }

  let imageUrl = null;
  if (req.file) {
    imageUrl = `/uploads/${req.file.filename}`;
  }

  try {
    const result = await query.run(
      'INSERT INTO posts (user_id, content, image_url) VALUES (?, ?, ?)',
      [req.user.id, content.trim(), imageUrl]
    );

    const post = await query.get(
      `
      SELECT 
        p.id, p.content, p.image_url, p.created_at, p.user_id,
        u.username, u.display_name, u.avatar,
        0 AS likes_count,
        0 AS comments_count,
        0 AS is_liked
      FROM posts p
      JOIN users u ON p.user_id = u.id
      WHERE p.id = ?
    `,
      [result.lastID]
    );

    res.status(201).json({ post });
  } catch (error) {
    console.error('Create post error:', error);
    res.status(500).json({ error: 'Failed to create post.' });
  }
});

// Get a single post details
router.get('/:id', optionalAuth, async (req, res) => {
  const currentUserId = req.userId || -1;
  const postId = req.params.id;

  try {
    const post = await query.get(
      `
      SELECT 
        p.id, p.content, p.image_url, p.created_at, p.user_id,
        u.username, u.display_name, u.avatar,
        (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes_count,
        (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments_count,
        (CASE WHEN ? > 0 THEN EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = ?) ELSE 0 END) AS is_liked
      FROM posts p
      JOIN users u ON p.user_id = u.id
      WHERE p.id = ?
    `,
      [currentUserId, currentUserId, postId]
    );

    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    post.is_liked = !!post.is_liked;
    res.json({ post });
  } catch (error) {
    console.error('Fetch post error:', error);
    res.status(500).json({ error: 'Failed to fetch post.' });
  }
});

// Toggle Like
router.post('/:id/like', authMiddleware, async (req, res) => {
  const postId = req.params.id;
  const userId = req.user.id;

  try {
    // Check if post exists
    const post = await query.get('SELECT id FROM posts WHERE id = ?', [postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    // Check if already liked
    const like = await query.get('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?', [userId, postId]);

    let liked = false;
    if (like) {
      // Unlike
      await query.run('DELETE FROM likes WHERE user_id = ? AND post_id = ?', [userId, postId]);
    } else {
      // Like
      await query.run('INSERT INTO likes (user_id, post_id) VALUES (?, ?)', [userId, postId]);
      liked = true;
    }

    const likesCount = await query.get('SELECT COUNT(*) AS count FROM likes WHERE post_id = ?', [postId]);

    res.json({ liked, likes_count: likesCount.count });
  } catch (error) {
    console.error('Toggle like error:', error);
    res.status(500).json({ error: 'Failed to toggle like.' });
  }
});

// Get comments for a post
router.get('/:id/comments', async (req, res) => {
  const postId = req.params.id;

  try {
    const comments = await query.all(
      `
      SELECT 
        c.id, c.content, c.created_at, c.user_id,
        u.username, u.display_name, u.avatar
      FROM comments c
      JOIN users u ON c.user_id = u.id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC
    `,
      [postId]
    );

    res.json({ comments });
  } catch (error) {
    console.error('Fetch comments error:', error);
    res.status(500).json({ error: 'Failed to fetch comments.' });
  }
});

// Add comment to a post
router.post('/:id/comments', authMiddleware, async (req, res) => {
  const postId = req.params.id;
  const userId = req.user.id;
  const { content } = req.body;

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Comment content cannot be empty.' });
  }

  try {
    // Check if post exists
    const post = await query.get('SELECT id FROM posts WHERE id = ?', [postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const result = await query.run(
      'INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)',
      [postId, userId, content.trim()]
    );

    const comment = await query.get(
      `
      SELECT 
        c.id, c.content, c.created_at, c.user_id,
        u.username, u.display_name, u.avatar
      FROM comments c
      JOIN users u ON c.user_id = u.id
      WHERE c.id = ?
    `,
      [result.lastID]
    );

    res.status(201).json({ comment });
  } catch (error) {
    console.error('Add comment error:', error);
    res.status(500).json({ error: 'Failed to add comment.' });
  }
});

module.exports = router;
