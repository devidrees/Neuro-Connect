import express from "express";
import { upload, saveUpload } from "../uploads.js";
import path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import Post from "../models/Post.js";
import {
  authenticate,
  authorize,
  requireActiveDoctor,
} from "../middleware/auth.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const router = express.Router();
router.use(authenticate, requireActiveDoctor);

// Keep the original records for reversible moderation. Only the feed view
// omits comments hidden by a moderator.
function visiblePost(post) {
  const data = post.toObject();
  data.comments = data.comments.filter((comment) => !comment.hidden);
  return data;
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

      const populatedPost = await Post.findOne({
        _id: post._id,
        isActive: true,
      })
        .populate("author", "name specialization profileImage")
        .populate("comments.user", "name profileImage");

      res.status(201).json({
        message: "Post created successfully",
        post: populatedPost,
      });
    } catch (error) {
      res
        .status(
          error.status ||
            (error.name === "CastError" || error.name === "ValidationError"
              ? 400
              : 500),
        )
        .json({
          message: error.status ? error.message : "Unable to process post",
        });
    }
  },
);

// Get all posts
router.get("/", authenticate, async (req, res) => {
  try {
    const posts = await Post.find({ isActive: true })
      .populate("author", "name specialization profileImage")
      .populate("comments.user", "name profileImage")
      .sort({ createdAt: -1 });

    res.json(posts.map(visiblePost));
  } catch (error) {
    res
      .status(
        error.status ||
          (error.name === "CastError" || error.name === "ValidationError"
            ? 400
            : 500),
      )
      .json({
        message: error.status ? error.message : "Unable to process post",
      });
  }
});

// Get posts by a specific doctor
router.get("/doctor/:doctorId", authenticate, async (req, res) => {
  try {
    const posts = await Post.find({
      isActive: true,
      author: req.params.doctorId,
    })
      .populate("author", "name specialization profileImage")
      .populate("comments.user", "name profileImage")
      .sort({ createdAt: -1 });

    res.json(posts.map(visiblePost));
  } catch (error) {
    res
      .status(
        error.status ||
          (error.name === "CastError" || error.name === "ValidationError"
            ? 400
            : 500),
      )
      .json({
        message: error.status ? error.message : "Unable to process post",
      });
  }
});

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

    const populatedPost = await Post.findOne({ _id: post._id, isActive: true })
      .populate("author", "name specialization profileImage")
      .populate("comments.user", "name profileImage");

    if (!populatedPost)
      return res.status(404).json({ message: "Post not found" });
    res.json(visiblePost(populatedPost));
  } catch (error) {
    res
      .status(
        error.status ||
          (error.name === "CastError" || error.name === "ValidationError"
            ? 400
            : 500),
      )
      .json({
        message: error.status ? error.message : "Unable to process post",
      });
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

    const populatedPost = await Post.findOne({ _id: post._id, isActive: true })
      .populate("author", "name specialization profileImage")
      .populate("comments.user", "name profileImage");

    if (!populatedPost)
      return res.status(404).json({ message: "Post not found" });
    res.json(visiblePost(populatedPost));
  } catch (error) {
    res
      .status(
        error.status ||
          (error.name === "CastError" || error.name === "ValidationError"
            ? 400
            : 500),
      )
      .json({
        message: error.status ? error.message : "Unable to process post",
      });
  }
});

export default router;
