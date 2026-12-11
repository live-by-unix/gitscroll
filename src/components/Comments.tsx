import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ThumbsUp, ThumbsDown, Pencil, Trash2, CornerDownRight, Loader2 } from 'lucide-react';
import type { Comment, SessionUser } from '../types';
import { api } from '../api';
import { useSession } from '../auth';

function timeAgo(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString();
}

function Avatar({ name, url, size = 32 }: { name: string | null; url: string | null; size?: number }) {
  if (url) return <img className="avatar" src={url} alt="" width={size} height={size} loading="lazy" />;
  return (
    <span className="avatar avatar--fallback" style={{ width: size, height: size, fontSize: size * 0.45 }}>
      {(name ?? '?')[0]?.toUpperCase()}
    </span>
  );
}

interface Props {
  repoKey: string;
  owner: string;
  name: string;
}

export function Comments({ repoKey, owner, name }: Props) {
  const { data: session } = useSession();
  const me = session?.user as SessionUser | undefined;
  const [comments, setComments] = useState<Comment[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  const load = useCallback(async (cur: string | null, append: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const qs = cur ? `?cursor=${encodeURIComponent(cur)}` : '';
      const data = await api<{ comments: Comment[]; next_cursor: string | null }>(
        `/repos/${owner}/${name}/comments${qs}`,
      );
      setComments((prev) => {
        const map = new Map(prev.map((c) => [c.id, c]));
        for (const c of data.comments) map.set(c.id, { ...map.get(c.id), ...c });
        return append ? [...prev, ...data.comments.filter((c) => !prev.some((p) => p.id === c.id))] : data.comments;
      });
      setCursor(data.next_cursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load comments');
    } finally {
      setLoading(false);
    }
  }, [owner, name]);

  useEffect(() => {
    setComments([]);
    load(null, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoKey]);

  const post = async (body: string, parentId: string | null) => {
    if (!body.trim() || posting) return;
    setPosting(true);
    try {
      await api(`/repos/${owner}/${name}/comments`, { method: 'POST', body: { body: body.trim(), parent_id: parentId } });
      if (parentId) {
        setReplyTo(null);
        setReplyDraft('');
      } else {
        setDraft('');
      }
      await load(null, false);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to post comment');
    } finally {
      setPosting(false);
    }
  };

  const reactToComment = async (commentId: string, type: 'like' | 'dislike') => {
    const target = findComment(comments, commentId);
    if (!target) return;
    const next = target.my_reaction === type ? null : type;
    patchComment(commentId, { my_reaction: next });
    try {
      await api(`/comments/${commentId}/reaction`, { method: 'PUT', body: { type: next } });
    } catch {
      patchComment(commentId, { my_reaction: target.my_reaction });
    }
  };

  const patchComment = (id: string, patch: Partial<Comment>) => {
    setComments((prev) => prev.map((c) => {
      if (c.id === id) return { ...c, ...patch };
      if (c.replies) return { ...c, replies: c.replies.map((r) => (r.id === id ? { ...r, ...patch } : r)) };
      return c;
    }));
  };

  const remove = async (c: Comment) => {
    if (!confirm('Delete this comment?')) return;
    try {
      await api(`/comments/${c.id}`, { method: 'DELETE' });
      await load(null, false);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to delete');
    }
  };

  return (
    <section className="comments" id="comments" aria-label="Comments">
      <h2 className="comments__title">Discussion</h2>

      {me ? (
        <form
          className="comment-form"
          onSubmit={(e) => { e.preventDefault(); post(draft, null); }}
        >
          <Avatar name={me.name ?? null} url={null} size={36} />
          <div className="comment-form__field">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Add a comment…"
              maxLength={5000}
              rows={2}
              aria-label="Comment"
            />
            <div className="comment-form__actions">
              <button type="submit" className="btn btn--primary" disabled={posting || !draft.trim()}>
                {posting ? 'Posting…' : 'Comment'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <p className="comments__signin">
          <Link to="/signin">Sign in</Link> to join the discussion.
        </p>
      )}

      {error && <p className="comments__error">{error}</p>}
      {loading && comments.length === 0 && (
        <p className="comments__loading"><Loader2 size={18} className="spin" /> Loading comments…</p>
      )}
      {!loading && !error && comments.length === 0 && (
        <p className="comments__empty">No comments yet. Start the conversation.</p>
      )}

      <ul className="comment-list">
        {comments.map((c) => (
          <CommentItem
            key={c.id}
            comment={c}
            me={me}
            onReply={(id) => { setReplyTo(replyTo === id ? null : id); setReplyDraft(''); }}
            replyTo={replyTo}
            replyDraft={replyDraft}
            setReplyDraft={setReplyDraft}
            onPostReply={(id, body) => post(body, id)}
            posting={posting}
            onReact={reactToComment}
            onDelete={remove}
            onEdit={(id, body) => api(`/comments/${id}`, { method: 'PATCH', body: { body } }).then(() => load(null, false))}
          />
        ))}
      </ul>

      {cursor && (
        <button className="btn btn--ghost" onClick={() => load(cursor, true)} disabled={loading}>
          {loading ? 'Loading…' : 'Load more comments'}
        </button>
      )}
    </section>
  );
}

function findComment(list: Comment[], id: string): Comment | null {
  for (const c of list) {
    if (c.id === id) return c;
    const found = c.replies ? findComment(c.replies, id) : null;
    if (found) return found;
  }
  return null;
}

interface ItemProps {
  comment: Comment;
  me: SessionUser | undefined;
  depth?: number;
  onReply: (id: string) => void;
  replyTo: string | null;
  replyDraft: string;
  setReplyDraft: (v: string) => void;
  onPostReply: (id: string, body: string) => void;
  posting: boolean;
  onReact: (id: string, type: 'like' | 'dislike') => void;
  onDelete: (c: Comment) => void;
  onEdit: (id: string, body: string) => void;
}

function CommentItem(p: ItemProps) {
  const { comment: c, me, depth = 0 } = p;
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(c.body);
  const isOwner = me?.id === c.user_id;
  const authorName = c.display_name || c.username || 'user';

  return (
    <li className={`comment ${depth > 0 ? 'comment--reply' : ''}`}>
      <div className="comment__avatar">
        <Avatar name={authorName} url={c.avatar_url} size={depth > 0 ? 28 : 36} />
      </div>
      <div className="comment__body">
        <div className="comment__head">
          <Link to={`/u/${c.username ?? c.user_id}`} className="comment__author">{authorName}</Link>
          {c.username && <span className="comment__handle">@{c.username}</span>}
          <span className="comment__time">{timeAgo(c.created_at)}</span>
          {c.updated_at !== c.created_at && <span className="comment__edited">(edited)</span>}
        </div>

        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (editBody.trim()) {
                p.onEdit(c.id, editBody.trim());
                setEditing(false);
              }
            }}
            className="comment__edit"
          >
            <textarea value={editBody} onChange={(e) => setEditBody(e.target.value)} rows={2} maxLength={5000} />
            <div className="comment__edit-actions">
              <button type="submit" className="btn btn--primary btn--sm">Save</button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <p className="comment__text">{c.body}</p>
        )}

        <div className="comment__actions">
          <button
            className={`mini-btn ${c.my_reaction === 'like' ? 'mini-btn--active' : ''}`}
            onClick={() => p.onReact(c.id, 'like')}
            aria-label="Like comment"
            aria-pressed={c.my_reaction === 'like'}
          >
            <ThumbsUp size={14} /> {c.likes > 0 && c.likes}
          </button>
          <button
            className={`mini-btn ${c.my_reaction === 'dislike' ? 'mini-btn--active mini-btn--dislike' : ''}`}
            onClick={() => p.onReact(c.id, 'dislike')}
            aria-label="Dislike comment"
            aria-pressed={c.my_reaction === 'dislike'}
          >
            <ThumbsDown size={14} /> {c.dislikes > 0 && c.dislikes}
          </button>
          {me && depth < 2 && (
            <button className="mini-btn" onClick={() => p.onReply(c.id)}>
              <CornerDownRight size={14} /> Reply
            </button>
          )}
          {isOwner && !editing && (
            <>
              <button className="mini-btn" onClick={() => { setEditing(true); setEditBody(c.body); }}>
                <Pencil size={14} /> Edit
              </button>
              <button className="mini-btn mini-btn--danger" onClick={() => p.onDelete(c)}>
                <Trash2 size={14} /> Delete
              </button>
            </>
          )}
        </div>

        {p.replyTo === c.id && me && (
          <form
            className="comment__reply-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (p.replyDraft.trim()) p.onPostReply(c.id, p.replyDraft);
            }}
          >
            <textarea
              value={p.replyDraft}
              onChange={(e) => p.setReplyDraft(e.target.value)}
              placeholder="Write a reply…"
              rows={2}
              maxLength={5000}
              autoFocus
            />
            <div className="comment__edit-actions">
              <button type="submit" className="btn btn--primary btn--sm" disabled={p.posting || !p.replyDraft.trim()}>
                Reply
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => p.onReply(c.id)}>Cancel</button>
            </div>
          </form>
        )}

        {c.replies && c.replies.length > 0 && (
          <ul className="comment-list comment-list--nested">
            {c.replies.map((r) => (
              <CommentItem key={r.id} {...p} comment={r} depth={depth + 1} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
