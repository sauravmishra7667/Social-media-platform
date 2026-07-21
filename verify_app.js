const { initDB, query, db } = require('./db');
const express = require('express');
const path = require('path');

// Port for test server
const PORT = 3050;
const BASE_URL = `http://localhost:${PORT}`;

// Import routes
const authRouter = require('./routes/auth');
const postsRouter = require('./routes/posts');
const usersRouter = require('./routes/users');

async function runTests() {
  console.log('--- STARTING SOCIAL MEDIA API INTEGRATION TESTS ---');

  // Setup express server
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/posts', postsRouter);
  app.use('/api/users', usersRouter);

  await initDB();

  // Clear existing database tables for clean test run
  console.log('Clearing database tables for clean run...');
  await query.run('DELETE FROM follows');
  await query.run('DELETE FROM likes');
  await query.run('DELETE FROM comments');
  await query.run('DELETE FROM posts');
  await query.run('DELETE FROM users');

  const server = app.listen(PORT, async () => {
    console.log(`Test server listening on port ${PORT}`);

    try {
      let token1 = '';
      let token2 = '';
      let postId = null;

      // 1. Register User 1
      console.log('\n[TEST 1] Registering user1 (spacewalker)...');
      const regRes1 = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'spacewalker',
          password: 'password123',
          display_name: 'Neil Armstrong'
        })
      });
      const regData1 = await regRes1.json();
      if (regRes1.status !== 201 || !regData1.token) {
        throw new Error(`Register user1 failed: ${JSON.stringify(regData1)}`);
      }
      token1 = regData1.token;
      console.log('✓ User 1 registered successfully.');

      // 2. Register User 2
      console.log('\n[TEST 2] Registering user2 (stargazer)...');
      const regRes2 = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'stargazer',
          password: 'password456',
          display_name: 'Carl Sagan'
        })
      });
      const regData2 = await regRes2.json();
      if (regRes2.status !== 201 || !regData2.token) {
        throw new Error(`Register user2 failed: ${JSON.stringify(regData2)}`);
      }
      token2 = regData2.token;
      console.log('✓ User 2 registered successfully.');

      // 3. Verify /auth/me for User 1
      console.log('\n[TEST 3] Verifying /auth/me for user1...');
      const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
        headers: { 'Authorization': `Bearer ${token1}` }
      });
      const meData = await meRes.json();
      if (meRes.status !== 200 || meData.user.username !== 'spacewalker') {
        throw new Error(`Auth me check failed: ${JSON.stringify(meData)}`);
      }
      console.log('✓ Auth me check succeeded.');

      // 4. Create Post (User 1)
      console.log('\n[TEST 4] Creating post as user1...');
      const postRes = await fetch(`${BASE_URL}/api/posts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token1}`
        },
        body: JSON.stringify({ content: 'Hello universe! This is my first orbital post.' })
      });
      const postData = await postRes.json();
      if (postRes.status !== 201 || !postData.post.id) {
        throw new Error(`Create post failed: ${JSON.stringify(postData)}`);
      }
      postId = postData.post.id;
      console.log(`✓ Post created successfully. ID: ${postId}`);

      // 5. Get Posts List (Explore)
      console.log('\n[TEST 5] Getting all posts (explore)...');
      const getPostsRes = await fetch(`${BASE_URL}/api/posts`);
      const getPostsData = await getPostsRes.json();
      if (getPostsRes.status !== 200 || getPostsData.posts.length !== 1) {
        throw new Error(`Get posts failed: ${JSON.stringify(getPostsData)}`);
      }
      console.log(`✓ Found ${getPostsData.posts.length} posts in explore feed.`);

      // 6. Like Post (User 2 likes User 1's post)
      console.log(`\n[TEST 6] Liking post ${postId} as user2...`);
      const likeRes = await fetch(`${BASE_URL}/api/posts/${postId}/like`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token2}` }
      });
      const likeData = await likeRes.json();
      if (likeRes.status !== 200 || !likeData.liked || likeData.likes_count !== 1) {
        throw new Error(`Like post failed: ${JSON.stringify(likeData)}`);
      }
      console.log('✓ Liked post successfully. Likes count: 1');

      // 7. Add Comment (User 2 comments on User 1's post)
      console.log(`\n[TEST 7] Adding comment to post ${postId} as user2...`);
      const commentRes = await fetch(`${BASE_URL}/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token2}`
        },
        body: JSON.stringify({ content: 'Stunning view from up here!' })
      });
      const commentData = await commentRes.json();
      if (commentRes.status !== 201 || !commentData.comment.id || commentData.comment.content !== 'Stunning view from up here!') {
        throw new Error(`Add comment failed: ${JSON.stringify(commentData)}`);
      }
      console.log('✓ Comment added successfully.');

      // 8. Follow User (User 2 follows User 1)
      console.log('\n[TEST 8] User2 (stargazer) following user1 (spacewalker)...');
      const followRes = await fetch(`${BASE_URL}/api/users/spacewalker/follow`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token2}` }
      });
      const followData = await followRes.json();
      if (followRes.status !== 200 || !followData.following) {
        throw new Error(`Follow user failed: ${JSON.stringify(followData)}`);
      }
      console.log('✓ Followed user successfully.');

      // 9. Verify Profile stats (User 1 profile details)
      console.log('\n[TEST 9] Verifying user1 profile stats as user2...');
      const profileRes = await fetch(`${BASE_URL}/api/users/spacewalker`, {
        headers: { 'Authorization': `Bearer ${token2}` }
      });
      const profileData = await profileRes.json();
      if (
        profileRes.status !== 200 || 
        profileData.user.followers_count !== 1 || 
        !profileData.user.is_following ||
        profileData.posts[0].likes_count !== 1 ||
        profileData.posts[0].comments_count !== 1
      ) {
        throw new Error(`Profile checks failed: ${JSON.stringify(profileData)}`);
      }
      console.log('✓ Profile stats verified: 1 Follower, 1 Post with 1 Like and 1 Comment.');

      // 10. Check Followed Feed (User 2 followed feed)
      console.log('\n[TEST 10] Verifying followed feed of user2 contains user1\'s post...');
      const feedRes = await fetch(`${BASE_URL}/api/posts?feed=followed`, {
        headers: { 'Authorization': `Bearer ${token2}` }
      });
      const feedData = await feedRes.json();
      if (feedRes.status !== 200 || feedData.posts.length !== 1 || feedData.posts[0].username !== 'spacewalker') {
        throw new Error(`Followed feed failed: ${JSON.stringify(feedData)}`);
      }
      console.log('✓ Followed feed check succeeded.');

      // 11. Suggestions Check
      console.log('\n[TEST 11] Checking follow suggestions for user1 (should not include user2 since user1 doesn\'t follow user2)...');
      const suggRes = await fetch(`${BASE_URL}/api/users/suggestions`, {
        headers: { 'Authorization': `Bearer ${token1}` }
      });
      const suggData = await suggRes.json();
      if (suggRes.status !== 200 || suggData.suggestions.length !== 1 || suggData.suggestions[0].username !== 'stargazer') {
        throw new Error(`Suggestions failed: ${JSON.stringify(suggData)}`);
      }
      console.log('✓ Suggestions check succeeded.');

      console.log('\n=========================================');
      console.log('ALL API TESTS COMPLETED SUCCESSFULLY! 🎉');
      console.log('=========================================');

      server.close(() => {
        db.close(() => {
          process.exit(0);
        });
      });

    } catch (err) {
      console.error('\n❌ TEST RUN ENCOUNTERED AN ERROR:', err.message);
      server.close(() => {
        db.close(() => {
          process.exit(1);
        });
      });
    }
  });
}

runTests();
