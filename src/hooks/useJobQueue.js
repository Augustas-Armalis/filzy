import { useEffect, useRef, useState } from "react";
import { mediaConcurrency } from "@/lib/device";
import { allowSleep, preventSleep } from "@/lib/wakelock";

const PROGRESS_EVERY = 90; // ms between progress repaints per item

/* A list whose items work through a job on their own: several at a time, with
   new ones joining whenever they like. Every item can be cancelled, changed and
   run again without touching the others.

   Items need an `id` and a `status`: "queued" starts as soon as there is room,
   then "working" → "done" | "error". Any other status just waits.
   run(item, { signal, update }) returns the `result`. */
export function useJobQueue(run, { name = "queue", concurrency = mediaConcurrency() } = {}) {
  const [items, setItems] = useState([]);
  const queue = useRef(null);
  if (!queue.current) queue.current = createQueue();
  queue.current.run = run;

  function createQueue() {
    const jobs = new Map(); // id -> AbortController
    let list = [];

    const commit = (next) => {
      list = next;
      setItems(next);
    };
    const patch = (id, change) => commit(list.map((item) => (item.id === id ? { ...item, ...change } : item)));

    const stop = (id) => {
      const job = jobs.get(id);
      jobs.delete(id);
      job?.abort();
    };

    const start = async (item) => {
      const controller = new AbortController();
      const current = () => jobs.get(item.id) === controller;
      jobs.set(item.id, controller);
      patch(item.id, { status: "working", progress: 0, statusText: "", error: "", result: null });
      let painted = 0;
      const update = (change) => {
        if (!current()) return;
        const now = performance.now();
        const onlyProgress = "progress" in change && Object.keys(change).length === 1;
        if (onlyProgress && change.progress < 1 && now - painted < PROGRESS_EVERY) return;
        painted = now;
        patch(item.id, change);
      };
      try {
        const result = await queue.current.run(item, { signal: controller.signal, update });
        if (current()) patch(item.id, { status: "done", progress: 1, statusText: "", result });
      } catch (error) {
        if (current()) patch(item.id, { status: "error", progress: 0, statusText: "", error: error?.message || "Something went wrong. Try again." });
      } finally {
        if (current()) jobs.delete(item.id);
        pump();
      }
    };

    const pump = () => {
      while (jobs.size < concurrency) {
        const next = list.find((item) => item.status === "queued" && !jobs.has(item.id));
        if (!next) break;
        void start(next);
      }
      if (jobs.size) void preventSleep(name);
      else void allowSleep(name);
    };

    return {
      get items() { return list; },
      add(added) {
        commit([...list, ...added]);
        pump();
      },
      patch,
      /** Change something and (re)start: replaces whatever the item was doing. */
      restart(id, change = {}) {
        stop(id);
        patch(id, { ...change, status: "queued", progress: 0, statusText: "", error: "", result: null });
        pump();
      },
      /** Change something and wait: it starts with the next restart. */
      hold(id, change = {}) {
        stop(id);
        patch(id, { ...change, status: "idle", progress: 0, statusText: "", error: "", result: null });
        pump();
      },
      remove(id) {
        stop(id);
        commit(list.filter((item) => item.id !== id));
        pump();
      },
      clear() {
        list.forEach((item) => stop(item.id));
        commit([]);
        pump();
      },
      stopAll() {
        list.forEach((item) => stop(item.id));
        pump();
      },
    };
  }

  useEffect(() => () => queue.current.stopAll(), []);

  return { ...queue.current, items };
}

/** Totals for a summary line and the main button. */
export function summarize(items) {
  const count = (status) => items.filter((item) => item.status === status).length;
  const done = count("done");
  const failed = count("error");
  const active = count("working") + count("queued");
  const share = items.reduce((sum, item) => sum + (["done", "error"].includes(item.status) ? 1 : item.status === "working" ? item.progress || 0 : 0), 0);
  return { total: items.length, done, failed, active, progress: items.length ? share / items.length : 0 };
}
