const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDB } = require('./db');

// Import routers
const authRouter = require('./routes/auth');
const postsRouter = require('./routes/posts');
const usersRouter = require('./routes/users');

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS
app.use(cors());

// Parse request bodies
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploads directory
// Crucial: we make sure the path is absolute and matches where multer saves uploads
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads')));

// Serve frontend static files
app.use(express.static(path.join(__dirname, 'public')));

// Mount API routes
app.use('/api/auth', authRouter);
app.use('/api/posts', postsRouter);
app.use('/api/users', usersRouter);

// Fallback: serve frontend SPA index.html for any other requests (except API)
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialize DB and start server
async function startServer() {
  await initDB();
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

startServer();
