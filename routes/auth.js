const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../db');
const { authMiddleware, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

// Helper to generate JWT token
function generateToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: '7d'
  });
}

// Register Route
router.post('/register', async (req, res) => {
  const { username, password, display_name } = req.body;

  // Basic Validation
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const cleanUsername = username.trim().toLowerCase();
  if (cleanUsername.length < 3 || cleanUsername.length > 20) {
    return res.status(400).json({ error: 'Username must be between 3 and 20 characters.' });
  }

  if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username can only contain alphanumeric characters and underscores.' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  try {
    // Check if user already exists
    const existingUser = await query.get('SELECT id FROM users WHERE username = ?', [cleanUsername]);
    if (existingUser) {
      return res.status(400).json({ error: 'Username is already taken.' });
    }

    // Hash Password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Save default avatar using a free UI Avatars service (which is clean and safe) or default path
    // We'll use a local fallback URL or UI avatars API
    const displayNameVal = display_name ? display_name.trim() : username;
    const initialAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(displayNameVal)}&background=7c3aed&color=fff&size=128`;

    // Insert user into DB
    const result = await query.run(
      'INSERT INTO users (username, password, display_name, avatar, bio) VALUES (?, ?, ?, ?, ?)',
      [cleanUsername, hashedPassword, displayNameVal, initialAvatar, '']
    );

    const user = {
      id: result.lastID,
      username: cleanUsername,
      display_name: displayNameVal,
      avatar: initialAvatar,
      bio: ''
    };

    const token = generateToken(user);
    res.status(201).json({ token, user });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Something went wrong during registration.' });
  }
});

// Login Route
router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const cleanUsername = username.trim().toLowerCase();

  try {
    // Find user
    const user = await query.get('SELECT * FROM users WHERE username = ?', [cleanUsername]);
    if (!user) {
      return res.status(400).json({ error: 'Invalid username or password.' });
    }

    // Match password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Invalid username or password.' });
    }

    const userData = {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      avatar: user.avatar,
      bio: user.bio
    };

    const token = generateToken(userData);
    res.json({ token, user: userData });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Something went wrong during login.' });
  }
});

// Get Current User Profile (Auth Check)
router.get('/me', authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
