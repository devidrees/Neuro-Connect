import express from "express";
import { upload, saveUpload } from "../uploads.js";
import Post from "../models/Post.js";
import {
  authenticate,
  authorize,
  requireActiveDoctor,
} from "../middleware/auth.js";

const router = express.Router();
router.use(authenticate, requireActiveDoctor);

// Keep the original records for reversible moderation. Only the feed view
// omits comments hidden by a moderator.
function visiblePost(post) {
  const data = post.toObject();
  data.comments = data.comments.filter((comment) => !comment.hidden);
  return data;
}

function postError(res, error) {
  const invalid = ["CastError", "ValidationError"].includes(error.name);
  return res.status(error.status || (invalid ? 400 : 500)).json({
    message: error.status ? error.message : "Unable to process post",
  });
}

function withProfiles(query) {
  return query
    .populate("author", "name specialization profileImage")
    .populate("comments.user", "name profileImage");
}

async function sendUpdatedPost(res, id) {
  const post = await withProfiles(Post.findOne({ _id: id, isActive: true }));
  if (!post) return res.status(404).json({ message: "Post not found" });
  return res.json(visiblePost(post));
}

// Create post (doctors only)
router.post(
  "/",
  authenticate,
  authorize("doctor"),
  requireActiveDoctor,
  upload(true).single("image"),
  async (req, res) => {
    try {
      const { title, content, category } = req.body;
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 200 ||
        typeof content !== "string" ||
        !content.trim() ||
        content.length > 20000 ||
        (category &&
          !["awareness", "tips", "article", "general"].includes(category))
      )
        return res.status(400).json({ message: "Invalid post" });

      const postData = {
        title,
        content,
        author: req.user._id,
        category: category || "general",
      };

      if (req.file) {
        postData.image = await saveUpload(req.file, req.user._id, "posts");
      }

      const post = new Post(postData);
      await post.save();

      const populatedPost = await withProfiles(
        Post.findOne({ _id: post._id, isActive: true }),
      );

      res.status(201).json({
        message: "Post created successfully",
        post: populatedPost,
      });
    } catch (error) {
      postError(res, error);
    }
  },
);

async function listPosts(req, res) {
  try {
    const filter = { isActive: true };
    if (req.params.doctorId) filter.author = req.params.doctorId;
    const posts = await withProfiles(Post.find(filter)).sort({ createdAt: -1 });
    res.json(posts.map(visiblePost));
  } catch (error) {
    postError(res, error);
  }
}

router.get("/", authenticate, listPosts);
router.get("/doctor/:doctorId", authenticate, listPosts);

// Like/Unlike post
router.post("/:postId/like", authenticate, async (req, res) => {
  try {
    const post = await Post.findOne({ _id: req.params.postId, isActive: true });
    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    const likeIndex = post.likes.findIndex(
      (like) => like.user.toString() === req.user._id.toString(),
    );

    if (likeIndex > -1) {
      // Unlike
      post.likes.splice(likeIndex, 1);
    } else {
      // Like
      post.likes.push({ user: req.user._id });
    }

    await post.save();

    await sendUpdatedPost(res, post._id);
  } catch (error) {
    postError(res, error);
  }
});

// Add comment
router.post("/:postId/comment", authenticate, async (req, res) => {
  try {
    const { content } = req.body;
    if (
      typeof content !== "string" ||
      !content.trim() ||
      content.length > 10000
    )
      return res.status(400).json({ message: "Invalid comment" });
    const post = await Post.findOne({ _id: req.params.postId, isActive: true });

    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    post.comments.push({
      user: req.user._id,
      content,
    });

    await post.save();

    await sendUpdatedPost(res, post._id);
  } catch (error) {
    postError(res, error);
  }
});

export default router;
