"use client";
import { EmptyState, PostsLoading } from "@/components/Skeleton";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive, useTablesLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { ReportDialog } from "@/components/ReportDialog";
import { Icon } from "@/components/Icon";
import { LikersSheet } from "@/components/LikersSheet";
import { UpcomingStrip } from "@/components/ScheduledRooms";
import { WelcomeChecklist } from "@/components/WelcomeChecklist";
import { WellbeingCard } from "@/components/Wellbeing";
import { PostCard, POST_SELECT, type Post } from "@/components/PostCard";
import { Seg } from "@/components/Seg";
import { POLL_DAYS, POLL_LABEL_MAX, POLL_MAX } from "@/components/Poll";
import { TopicsSheet, useTopics } from "@/components/TopicsSheet";
import { enablePush, pushStatus } from "@/lib/push";
import { type Profile } from "@/lib/types";
import { friendlyError, toast } from "@/lib/toast";

type Mode = "all" | "following";
const MODE_KEY = "psy_feed_mode";
type Room = { id: string; title: string; host: Profile; room_participants: { user_id: string; last_seen: string }[] };

export default function Feed() {
  const { me } = useAuth();
  const router = useRouter();
  const [posts, setPosts] = useState<Post[]>([]);
  const { topics, follows, toggleFollow, topicName } = useTopics(me!.id);
  const [mode, setModeState] = useState<Mode>("all");
  const [picker, setPicker] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [filter, setFilter] = useState("");
  const [body, setBody] = useState("");
  const [topic, setTopic] = useState("general");
  // Poll in the composer: null when off, otherwise the choices typed so far.
  const [poll, setPoll] = useState<string[] | null>(null);
  const [pollDays, setPollDays] = useState(3);
  const pollChoices = (poll || []).map((o) => o.trim()).filter(Boolean);
  const pollDupe = new Set(pollChoices.map((o) => o.toLowerCase())).size !== pollChoices.length;
  const pollOk = !poll || (pollChoices.length >= 2 && !pollDupe);
  const resetComposer = () => { setBody(""); setPoll(null); setPollDays(3); setFocus(false); };
  const [report, setReport] = useState<{ user: string; post: string } | null>(null);
  const [focus, setFocus] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  // Opened from the "New post" button on another page: jump straight into writing.
  useEffect(() => {
    const open = () => {
      setFocus(true);
      setTimeout(() => { composer.current?.scrollIntoView({ behavior: "smooth", block: "center" }); composer.current?.focus(); }, 50);
    };
    const params = new URLSearchParams(window.location.search);
    if (params.get("compose")) { open(); window.history.replaceState(null, "", "/feed"); }
    // A topic opened from search: show that topic with its Follow button.
    const t = params.get("topic");
    if (t) {
      setFilter(t); window.history.replaceState(null, "", "/feed");
      setTimeout(() => document.getElementById("topic-card")?.scrollIntoView({ behavior: "smooth", block: "center" }), 400);
    }
    // Older post links (/feed#<post id>, e.g. from like alerts) open the post on its own page.
    const h = window.location.hash.slice(1);
    if (/^[0-9a-f-]{36}$/i.test(h)) router.replace(`/posts/${h}`);
    window.addEventListener("psy:compose", open);
    return () => window.removeEventListener("psy:compose", open);
  }, [router]);
  const [likersOf, setLikersOf] = useState<{ id: string; kind: "likes" | "helpful" } | null>(null);
  const closeLikers = useCallback(() => setLikersOf(null), []);
  const [askPush, setAskPush] = useState(false);
  const [welcomeOn, setWelcomeOn] = useState(false);
  const [pushMsg, setPushMsg] = useState("");
  useEffect(() => {
    let hidden = false; try { hidden = localStorage.getItem("psy_push_hide") === "1"; } catch { /* ignore */ }
    if (!hidden) pushStatus().then((st) => setAskPush(st === "off"));
  }, []);

  // All or Following: remembered on this device only.
  useEffect(() => { try { if (localStorage.getItem(MODE_KEY) === "following") setModeState("following"); } catch { /* ignore */ } }, []);
  const setMode = (m: Mode) => { setModeState(m); setFilter(""); try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ } };
  const followKey = follows === null ? "" : [...follows].sort().join(",");

  const load = useCallback(async () => {
    if (mode === "following" && follows === null) return; // wait for the follow list
    if (mode === "following" && !follows!.length) { setPosts([]); setLoaded(true); return; }
    let q = sb().from("posts").select(POST_SELECT).order("created_at", { ascending: false }).limit(50);
    if (filter) q = q.eq("topic", filter);
    else if (mode === "following") q = q.in("topic", follows!);
    const { data } = await q;
    setPosts((data || []) as Post[]);
    setLoaded(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, mode, followKey]);

  useEffect(() => { load(); }, [load]);
  useLive(load);
  // Likes, Helpful marks, comments and poll totals from anyone show up without a refresh.
  useTablesLive(["post_likes", "post_helpful", "comments", "poll_options"], load);
  // Live rooms: load now, on every refresh, and the moment any room starts or ends.
  const loadRooms = useCallback(() => {
    sb().rpc("end_stale_rooms").then(() => sb().from("rooms").select("id,title,host:profiles!rooms_host_fkey(*),room_participants(user_id,last_seen)").eq("live", true).eq("is_private", false).order("created_at", { ascending: false }).limit(10)
      .then(({ data }: { data: Room[] | null }) => setRooms(data || [])));
  }, []);
  useEffect(() => {
    loadRooms();
    const ch = sb().channel("feed-rooms").on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, loadRooms).subscribe();
    return () => { sb().removeChannel(ch); };
  }, [loadRooms]);
  useLive(loadRooms);

  const showToast = (t: string) => toast(t);
  const following = (slug: string) => !!follows?.includes(slug);
  const chipTopics = mode === "following" ? topics.filter((t) => following(t.slug)) : topics;

  const share = async (p: Post) => {
    const url = `${location.origin}/posts/${p.id}`;
    try { if (navigator.share) await navigator.share({ title: "PsyHuddle", text: p.body.slice(0, 100), url }); else { await navigator.clipboard.writeText(url); showToast("Link copied"); } } catch { /* cancelled */ }
  };

  // Push prompt waits until the welcome steps are closed, so new members see one ask at a time.
  const pushCard = askPush && !welcomeOn && (
    <div className="card flex items-center gap-3">
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-onbrand"><Icon name="bell" size={20} /></div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold">Turn on notifications</div>
        <div className="text-[0.8125rem] text-muted">{pushMsg || "Know right away when someone messages you, even with the app closed."}</div>
      </div>
      <button className="btn-primary !min-h-10 !px-4 !py-1.5 text-sm" onClick={async () => { const r = await enablePush(me!.id); if (r === "On") setAskPush(false); else setPushMsg(r); }}>Turn on</button>
      <button className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted hover:text-ink" aria-label="Dismiss" onClick={() => { setAskPush(false); try { localStorage.setItem("psy_push_hide", "1"); } catch { /* ignore */ } }}><Icon name="x" size={18} /></button>
    </div>
  );

  const listening = (r: Room) => r.room_participants.filter((x) => Date.now() - new Date(x.last_seen).getTime() < 180000).length;

  return (
    <div className="space-y-4">
      {/* New members: four first steps, ticked off as they go. Shows the next step only, closable. */}
      <WelcomeChecklist follows={follows} onPickTopics={() => setPicker(true)} onShown={setWelcomeOn} />

      {/* Once a day, from a member's second day: a private "How are you doing?" with support links. */}
      <WellbeingCard />

      {/* Live rooms: floating bubbles with a turning lime-to-coral ring. Only shown while someone is live; the Rooms tab covers the rest. */}
      {rooms.length > 0 && <section className="rise" style={{ "--i": 0 } as React.CSSProperties}>
        <h2 className="sec mb-1 mt-1">Live now <Link href="/rooms">See all {rooms.length}</Link></h2>
        <div className="no-bar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-2 sm:-mx-5 sm:px-5">
          {rooms.map((r, i) => (
            <Link key={r.id} href={`/rooms/${r.id}`} data-haptic="join" aria-label={`${r.title}, ${listening(r)} listening. Join`} className="tap flex w-[84px] shrink-0 flex-col items-center gap-2 text-center">
              <span className="bob relative grid h-[76px] w-[76px] place-items-center" style={{ animationDelay: `${-i * 0.8}s` }}>
                <span className="spin ring-live absolute inset-0 rounded-full" aria-hidden />
                <span className="relative rounded-full border-[3px] border-cream"><Avatar p={r.host} size={64} /></span>
                <span className="absolute -bottom-1.5 flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[0.75rem] font-extrabold text-onaccent"><span className="eq !h-2.5" aria-hidden><i className="!h-2.5 !w-[2px]" /><i className="!h-2.5 !w-[2px]" /><i className="!h-2.5 !w-[2px]" /></span>{listening(r)}</span>
              </span>
              <span className="line-clamp-2 text-[0.8125rem] font-semibold leading-tight">{r.title}</span>
            </Link>
          ))}
          <Link href="/rooms" data-haptic="tick" className="tap flex w-[84px] shrink-0 flex-col items-center gap-2 text-center">
            <span className="grid h-[76px] w-[76px] place-items-center rounded-full border-2 border-dashed border-ink/30 bg-surface text-ink"><Icon name="plus" size={28} /></span>
            <span className="text-[0.8125rem] font-semibold leading-tight">Start a room</span>
          </Link>
        </div>
      </section>}

      {/* Composer */}
      <form id="compose" className="card rise space-y-3" style={{ "--i": 1 } as React.CSSProperties} onSubmit={async (e) => {
        e.preventDefault(); if (!body.trim() || !pollOk) return;
        const { error } = poll
          ? await sb().rpc("create_poll_post", { p_body: body.trim(), p_topic: topic, p_options: pollChoices, p_days: pollDays })
          : await sb().from("posts").insert({ author: me!.id, body: body.trim(), topic });
        if (!error) { resetComposer(); load(); if (poll) toast.ok("Your poll is live"); }
        else toast.error(friendlyError(error, poll ? "post your poll" : "post that"));
      }}>
        <div className="flex gap-3">
          <Avatar p={me!} size={40} />
          <textarea ref={composer} className={`flex-1 resize-none rounded-[22px] bg-cream px-4 py-2.5 text-base text-ink outline-none transition-[height] placeholder:text-muted focus:ring-2 focus:ring-brand ${focus || body || poll ? "min-h-28" : "h-11"}`}
            placeholder={poll ? "Ask your question… e.g. Which screening tool do you use for adult ADHD?" : "Share with the circle…"} value={body} onFocus={() => setFocus(true)} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
        </div>
        {(focus || body || poll) && (
          <>
            {poll && (
              <fieldset className="slidein min-w-0 space-y-2 rounded-[22px] bg-cream p-3">
                <legend className="sr-only">Poll choices</legend>
                <div className="flex items-center gap-1.5 px-1 text-[0.8125rem] font-bold text-brandink"><Icon name="chart" size={15} /> Poll choices <span className="font-normal text-muted">· 2 to {POLL_MAX}</span></div>
                {poll.map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input className="min-h-11 min-w-0 flex-1 rounded-2xl border-[1.5px] border-mist bg-surface px-4 py-2 text-base text-ink outline-none placeholder:text-muted focus:border-brandink"
                      placeholder={`Choice ${i + 1}${i >= 2 ? " (optional)" : ""}`} value={o} maxLength={POLL_LABEL_MAX} aria-label={`Choice ${i + 1}`}
                      onChange={(e) => setPoll(poll.map((x, k) => (k === i ? e.target.value : x)))} />
                    {poll.length > 2 && <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" aria-label={`Remove choice ${i + 1}`} onClick={() => setPoll(poll.filter((_, k) => k !== i))}><Icon name="x" size={18} /></button>}
                  </div>
                ))}
                {poll.length < POLL_MAX && <button type="button" data-haptic="tick" className="flex min-h-10 items-center gap-1.5 px-1 text-sm font-bold text-brandink hover:underline" onClick={() => setPoll([...poll, ""])}><Icon name="plus" size={16} /> Add a choice</button>}
                {pollDupe && <p className="px-1 text-[0.8125rem] font-semibold text-accentink">Two choices are the same. Make each one different.</p>}
                <div className="px-1 pt-1 text-[0.8125rem] font-bold text-ink">Poll runs for</div>
                <div className="flex flex-wrap gap-2">
                  {POLL_DAYS.map(([d, l]) => <button type="button" key={d} data-haptic="tick" aria-pressed={pollDays === d} onClick={() => setPollDays(d)} className={pollDays === d ? "chip-on !min-h-10 !px-3 !text-sm" : "chip-off !min-h-10 !px-3 !text-sm"}>{l}</button>)}
                </div>
                <p className="px-1 text-[0.8125rem] text-muted">Votes are anonymous. Members see only the totals.</p>
              </fieldset>
            )}
            <div className="flex flex-wrap gap-2">
              {topics.map((t) => <button type="button" key={t.slug} onClick={() => setTopic(t.slug)} data-haptic="tick" className={topic === t.slug ? "chip-on !min-h-10 !px-3 !text-sm" : "chip-off !min-h-10 !px-3 !text-sm"}>#{t.name}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" data-haptic="tick" aria-pressed={!!poll} onClick={() => setPoll(poll ? null : ["", ""])}
                className={`${poll ? "chip-on" : "chip-off"} !min-h-10 shrink-0 !px-3.5 !text-sm`}><Icon name="chart" size={16} />{poll ? "Remove poll" : "Add a poll"}</button>
              <p className="min-w-0 flex-1 basis-40 text-[0.8125rem] text-muted">No case details or anything that could identify a client.</p>
              <div className="ml-auto flex gap-2">
                <button type="button" className="btn-ghost" onClick={() => { if ((!body.trim() && !pollChoices.length) || confirm("Discard this post?")) { resetComposer(); composer.current?.blur(); } }}>Cancel</button>
                <button data-haptic="send" className="btn-primary px-6" disabled={!body.trim() || !pollOk}>Post</button>
              </div>
            </div>
          </>
        )}
      </form>

      {/* All / Following, then topic chips */}
      <div>
        <h2 className="sec mb-3 mt-2">From your circle {follows && <button onClick={() => setPicker(true)}>{follows.length ? "Edit topics" : "Follow topics"}</button>}</h2>
        <Seg<Mode> className="mb-3" value={mode} onChange={setMode} items={[["all", "All posts"], ["following", <span key="f">Following{follows && follows.length > 0 ? ` · ${follows.length}` : ""}</span>]]} />
        {chipTopics.length > 0 && (
          <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
            <button data-haptic="tick" onClick={() => setFilter("")} className={`shrink-0 ${!filter ? "chip-on" : "chip-off"}`}>{mode === "following" ? "All I follow" : "All topics"}</button>
            {chipTopics.map((t) => <button key={t.slug} data-haptic="tick" onClick={() => setFilter(t.slug)} className={`shrink-0 ${filter === t.slug ? "chip-on" : "chip-off"}`}>{t.name}</button>)}
          </div>
        )}
      </div>

      {/* One topic open: follow it from here */}
      {filter && (
        <div id="topic-card" className="slidein card flex items-center gap-3 !py-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand font-display text-xl font-extrabold text-onbrand" aria-hidden>#</div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold">{topicName(filter)}</div>
            <div className="text-[0.8125rem] text-muted">{following(filter) ? "In your Following feed" : "Follow to see it in Following"}</div>
          </div>
          <FollowButton on={following(filter)} onClick={() => toggleFollow(filter).then((r) => r && showToast(r))} />
        </div>
      )}

      {/* Following, but no topics yet: pick some right here */}
      {mode === "following" && follows !== null && follows.length === 0 && (
        <div className="slidein card space-y-3 py-6 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="plus" size={26} /></div>
          <div>
            <div className="font-bold">Follow 3 topics you care about</div>
            <p className="muted">Posts in those topics show up here, newest first.</p>
          </div>
          <button data-haptic="tick" className="btn-primary mx-auto px-6" onClick={() => setPicker(true)}>Choose topics</button>
        </div>
      )}

      {!loaded && <PostsLoading />}
      {loaded && posts.length === 0 && !(mode === "following" && follows?.length === 0) && (
        <EmptyState icon="comment"
          title={filter ? `Nothing in ${topicName(filter)} yet` : mode === "following" ? "Quiet in your topics" : "No posts yet"}
          text={mode === "following" && !filter ? "No posts yet in the topics you follow. Follow a few more, or start the conversation yourself." : "Be the first to start a conversation. A question, a reading tip or an event all work."}
          action={{ label: "Write a post", icon: "edit", onClick: () => window.dispatchEvent(new Event("psy:compose")) }}
          more={mode === "following" && !filter ? { label: "Follow more topics", onClick: () => setPicker(true) } : undefined} />
      )}
      <div className="space-y-3">
        {posts.map((p, i) => (
          <Fragment key={p.id}>
            <PostCard p={p} me={me!} index={i + 2} topicName={topicName} onChanged={load}
              onTopic={(slug) => { setFilter(slug); window.scrollTo({ top: 0, behavior: "smooth" }); }}
              onReport={(user, post) => setReport({ user, post })} onShare={share}
              onPeople={(id, kind) => setLikersOf({ id, kind })} onToast={showToast} />
            {/* One quiet card tucked into the feed at a time, so the top of Home stays about posts. */}
            {i === Math.min(2, posts.length - 1) && !filter && rooms.length === 0 && <UpcomingStrip max={1} />}
            {i === Math.min(5, posts.length - 1) && pushCard}
          </Fragment>
        ))}
      </div>
      {picker && <TopicsSheet topics={topics} follows={follows || []} onToggle={(slug) => toggleFollow(slug).then((r) => r && showToast(r))} onClose={() => setPicker(false)} />}
      {likersOf && <LikersSheet postId={likersOf.id} kind={likersOf.kind} onClose={closeLikers} />}
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}

/** Follow / Following pill. Turning it on gives a little pop. */
function FollowButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  const [pop, setPop] = useState(0);
  return (
    <button data-haptic={on ? "soft" : "tick"} aria-pressed={on} onClick={() => { if (!on) setPop(Date.now()); onClick(); }}
      className={`${on ? "chip-on" : "btn-primary"} !min-h-10 shrink-0 !px-4 !py-1.5 text-sm`}>
      <span key={pop} className={pop ? "pop inline-flex" : "inline-flex"}><Icon name={on ? "check" : "plus"} size={16} /></span>{on ? "Following" : "Follow"}
    </button>
  );
}
