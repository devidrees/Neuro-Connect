import express from "express";
import mongoose from "mongoose";
import { authenticate, authorize } from "../middleware/auth.js";
import User from "../models/User.js";
import Post from "../models/Post.js";
import Session from "../models/Session.js";
import Upload from "../models/Upload.js";
import Message from "../models/Message.js";
import AdminEvent from "../models/AdminEvent.js";
import FollowUp from "../models/FollowUp.js";
import { moderationReasons, reviewReasons } from "../../shared/admin.js";

const router = express.Router();
router.use(authenticate, authorize("admin"));
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const pageSize = 10;
const day = 86400000;
const dateKey = (value) => new Date(value).toISOString().slice(0, 10);
const conflict = () =>
  Object.assign(new Error("This item changed. Refresh and try again."), {
    status: 409,
  });
const bad = (res) =>
  res.status(400).json({ message: "Check the selected action and reason." });

function search(value) {
  if (typeof value !== "string") return null;
  const query = value.trim().slice(0, 80);
  return query
    ? new RegExp(query.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"), "i")
    : null;
}
async function paginate(Model, filter, page, query) {
  const total = await Model.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(pages, Math.max(1, parseInt(page, 10) || 1));
  const items = await query
    .skip((current - 1) * pageSize)
    .limit(pageSize)
    .lean();
  return { items, page: current, pages, total };
}

// Record intent before an action. A failed or interrupted operation must
// never be presented as a completed decision.
export async function decision(actor, fields, apply) {
  const log = await AdminEvent.create({ actor, ...fields });
  try {
    await apply();
  } catch (error) {
    await AdminEvent.updateOne(
      { _id: log._id },
      { $set: { outcome: "failed" } },
    );
    throw error;
  }
  await AdminEvent.updateOne(
    { _id: log._id },
    { $set: { outcome: "completed" } },
  );
}

const directoryFields =
  "name email role createdAt isActive verificationStatus specialization";
router.get(
  "/directory",
  wrap(async (req, res) => {
    const { role, status, q, order, page, follow } = req.query;
    const filter = {};
    if (["student", "doctor", "admin"].includes(role)) filter.role = role;
    if (["approved", "rejected", "pending"].includes(status)) {
      filter.role = "doctor";
      filter.verificationStatus = status;
    }
    if (status === "active" || status === "inactive")
      filter.isActive = status === "active";
    const pattern = search(q);
    if (pattern)
      filter.$or = [
        { name: pattern },
        { email: pattern },
        { specialization: pattern },
      ];
    if (follow === "yes") filter._id = { $in: await FollowUp.distinct("_id") };
    const sort =
      order === "name"
        ? { name: 1, _id: 1 }
        : { createdAt: order === "oldest" ? 1 : -1, _id: 1 };
    const result = await paginate(
      User,
      filter,
      page,
      User.find(filter).select(directoryFields).sort(sort),
    );
    const marks = await FollowUp.find({
      _id: { $in: result.items.map((item) => item._id) },
    }).lean();
    const flags = new Map(marks.map((mark) => [String(mark._id), mark.reason]));
    res.json({
      ...result,
      items: result.items.map((item) => ({
        ...item,
        followUp: flags.get(String(item._id)) || null,
      })),
    });
  }),
);

router.get(
  "/directory/:id",
  wrap(async (req, res) => {
    const account = await User.findById(req.params.id)
      .select(
        directoryFields +
          " qualifications experience licenseNumber verificationDate documents",
      )
      .lean();
    if (!account)
      return res.status(404).json({ message: "Account not found." });
    const flag = await FollowUp.findById(account._id).lean();
    res.json({ ...account, followUp: flag?.reason || null });
  }),
);

router.patch(
  "/directory/:id/follow-up",
  wrap(async (req, res) => {
    const { enabled, reason } = req.body || {};
    if (
      typeof enabled !== "boolean" ||
      (enabled && !reviewReasons.includes(reason))
    )
      return bad(res);
    const account = await User.findOne({
      _id: req.params.id,
      role: { $in: ["student", "doctor"] },
    }).select("_id");
    if (!account)
      return res.status(404).json({ message: "Account not found." });
    await decision(
      req.user.id,
      {
        group: "accounts",
        account: account.id,
        action: enabled ? "Flagged for follow-up" : "Resolved follow-up",
        reason: enabled ? reason : undefined,
      },
      async () => {
        if (enabled) await FollowUp.create({ _id: account._id, reason });
        else if (!(await FollowUp.deleteOne({ _id: account._id })).deletedCount)
          throw conflict();
      },
    );
    res.sendStatus(204);
  }),
);

router.get(
  "/content",
  wrap(async (req, res) => {
    const { status, category, page, q } = req.query;
    const filter = {};
    if (["awareness", "tips", "article", "general"].includes(category))
      filter.category = category;
    if (status === "hidden" || status === "published")
      filter.isActive = status === "published";
    if (status === "comments") filter["comments.hidden"] = true;
    const pattern = search(q);
    if (pattern) filter.title = pattern;
    const result = await paginate(
      Post,
      filter,
      page,
      Post.find(filter)
        .select("title category author isActive createdAt comments.hidden")
        .populate("author", "name")
        .sort({ createdAt: -1, _id: 1 }),
    );
    result.items = result.items.map(({ comments, ...item }) => ({
      ...item,
      commentCount: comments.length,
      hiddenComments: comments.filter((c) => c.hidden).length,
    }));
    res.json(result);
  }),
);

router.get(
  "/content/:id",
  wrap(async (req, res) => {
    const post = await Post.findById(req.params.id)
      .select("-likes")
      .populate("author", "name")
      .populate("comments.user", "name")
      .lean();
    if (!post) return res.status(404).json({ message: "Post not found." });
    res.json(post);
  }),
);

router.patch(
  "/content/:id/visibility",
  wrap(async (req, res) => {
    const { visible, commentId, reason } = req.body || {};
    if (
      typeof visible !== "boolean" ||
      (!visible && !moderationReasons.includes(reason)) ||
      (commentId !== undefined && !mongoose.isObjectIdOrHexString(commentId))
    )
      return bad(res);
    const id = req.params.id;
    const filter = commentId
      ? {
          _id: id,
          comments: {
            $elemMatch: {
              _id: commentId,
              hidden: visible ? true : { $ne: true },
            },
          },
        }
      : { _id: id, isActive: !visible };
    const change = commentId
      ? { "comments.$.hidden": !visible }
      : { isActive: visible };
    await decision(
      req.user.id,
      {
        group: "content",
        post: id,
        comment: commentId,
        reason: visible ? undefined : reason,
        action:
          (visible ? "Restored " : "Hid ") + (commentId ? "comment" : "post"),
      },
      async () => {
        const changed = await Post.updateOne(filter, { $set: change });
        if (!changed.modifiedCount) throw conflict();
      },
    );
    res.sendStatus(204);
  }),
);

router.get(
  "/events",
  wrap(async (req, res) => {
    const filter = {};
    if (["doctors", "accounts", "content"].includes(req.query.group))
      filter.group = req.query.group;
    if (["pending", "completed", "failed"].includes(req.query.outcome))
      filter.outcome = req.query.outcome;
    const query = AdminEvent.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .populate("account", "name")
      .populate("post", "title")
      .populate("actor", "name");
    res.json(await paginate(AdminEvent, filter, req.query.page, query));
  }),
);

async function daily(Model, start) {
  return Model.aggregate([
    { $match: { createdAt: { $gte: start } } },
    {
      $group: {
        _id: {
          $dateToString: {
            date: "$createdAt",
            format: "%Y-%m-%d",
            timezone: "UTC",
          },
        },
        count: { $sum: 1 },
      },
    },
  ]);
}
const counts = (rows) =>
  Object.fromEntries(rows.map((row) => [row._id, row.count]));
router.get(
  "/reports",
  wrap(async (req, res) => {
    const days = [7, 30, 90].includes(Number(req.query.days))
      ? Number(req.query.days)
      : 7;
    const now = new Date();
    const today = new Date(dateKey(now));
    const start = new Date(+today - (days - 1) * day);
    // Keep every counseling query aggregate-only. No patient, clinician, chat or appointment fields leave this endpoint.
    const [
      registrations,
      requests,
      messages,
      uploads,
      statuses,
      waiting,
      overdue,
      upcoming,
    ] = await Promise.all([
      daily(User, start),
      daily(Session, start),
      daily(Message, start),
      daily(Upload, start),
      Session.aggregate([
        { $match: { createdAt: { $gte: start } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Session.countDocuments({ status: "pending" }),
      Session.countDocuments({
        status: "pending",
        createdAt: { $lte: new Date(+now - 2 * day) },
      }),
      Session.countDocuments({
        status: "approved",
        preferredDateTime: { $gte: now, $lt: new Date(+now + 7 * day) },
      }),
    ]);
    const series = {
      registrations: counts(registrations),
      requests: counts(requests),
      messages: counts(messages),
      uploads: counts(uploads),
    };
    const timeline = Array.from({ length: days }, (_, index) => {
      const date = dateKey(+start + index * day);
      return {
        date,
        ...Object.fromEntries(
          Object.entries(series).map(([name, values]) => [
            name,
            values[date] || 0,
          ]),
        ),
      };
    });
    res.json({
      timeline,
      statuses: counts(statuses),
      waiting,
      overdue,
      upcoming,
    });
  }),
);
export default router;
