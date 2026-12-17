"use client";

// The admin page: platform admins set up classes for instructors, switch
// their buckets and class rules, and run the platform's own settings.
// docs/modules-design.md, section 8. Everything it reads and writes goes
// through functions that check the caller is a platform admin (0067-0069).

import { useCallback, useEffect, useState } from "react";
import { FIcon } from "@/faculty/icons";
import "@/faculty/faculty.css";
import "./admin.css";
import { amPlatformAdmin, listClasses } from "./data";
import type { AdminClass } from "./model";
import { ClassesScreen } from "./ClassesScreen";
import { NewClassScreen } from "./NewClassScreen";
import { ClassScreen } from "./ClassScreen";
import { BucketsScreen, RulesScreen } from "./CatalogueScreens";
import { PlatformScreen } from "./PlatformScreen";
import { BUCKETS } from "@/buckets/registry";
import { RULES } from "@/classRules/registry";

type Screen = "classes" | "new" | "class" | "buckets" | "rules" | "platform";

export function AdminApp({
  uid,
  account,
  onSignOut,
}: {
  uid: string;
  account: string;
  onSignOut: () => Promise<void>;
}) {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [classes, setClasses] = useState<AdminClass[] | null>(null);
  const [screen, setScreen] = useState<Screen>("classes");
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setClasses(await listClasses());
  }, []);

  useEffect(() => {
    let alive = true;
    amPlatformAdmin().then((yes) => {
      if (!alive) return;
      setAdmin(yes);
      if (yes) reload().catch((e: unknown) => alive && setError(String((e as Error)?.message ?? e)));
    });
    return () => {
      alive = false;
    };
  }, [reload]);

  if (admin === null) {
    return (
      <div className="fv ad">
        <div className="fv-main">
          <div className="fv-panel ad-panel">
            <p className="fv-sub">Loading…</p>
          </div>
        </div>
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="fv ad">
        <div className="fv-main">
          <div className="fv-panel ad-panel" id="ad-notadmin">
            <h1 className="fv-h1 ad-h1">This page is for platform admins</h1>
            <p className="ad-lede">
              You&rsquo;re signed in as <strong>{account}</strong>, which isn&rsquo;t a platform admin.
              Your classes are in the app.
            </p>
            <div className="ad-btns" style={{ justifyContent: "flex-start" }}>
              <a className="fv-btn primary" href="/ck">
                Go to my classes
              </a>
              <button type="button" className="fv-btn outline" onClick={() => void onSignOut()}>
                Sign out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const open = classes?.find((c) => c.id === openId) ?? null;
  const go = (s: Screen) => {
    setScreen(s);
    setError(null);
  };

  const nav: { id: Screen; label: string; icon: string; count?: number }[] = [
    { id: "classes", label: "Classes", icon: "school", count: classes?.length },
    { id: "buckets", label: "Buckets", icon: "groups", count: BUCKETS.length },
    { id: "rules", label: "Class rules", icon: "edit", count: RULES.length },
    { id: "platform", label: "Platform", icon: "sparkle" },
  ];
  const navOn = (id: Screen) => id === screen || (id === "classes" && (screen === "new" || screen === "class"));

  const body = () => {
    if (!classes) {
      return (
        <div className="fv-panel ad-panel">
          {error ? <div className="ad-error" role="alert">{error}</div> : <p className="fv-sub">Loading…</p>}
        </div>
      );
    }
    switch (screen) {
      case "new":
        return (
          <NewClassScreen
            onCancel={() => go("classes")}
            onCreated={(id) => {
              reload()
                .then(() => {
                  setOpenId(id);
                  go("class");
                })
                .catch((e: unknown) => setError(String((e as Error)?.message ?? e)));
            }}
          />
        );
      case "class":
        return open ? (
          <ClassScreen key={open.id} cls={open} onBack={() => go("classes")} onChanged={reload} />
        ) : (
          <ClassesScreen classes={classes} onOpen={(id) => { setOpenId(id); go("class"); }} onNew={() => go("new")} />
        );
      case "buckets":
        return <BucketsScreen classes={classes} />;
      case "rules":
        return <RulesScreen classes={classes} />;
      case "platform":
        return <PlatformScreen myId={uid} />;
      default:
        return (
          <ClassesScreen
            classes={classes}
            onOpen={(id) => {
              setOpenId(id);
              go("class");
            }}
            onNew={() => go("new")}
          />
        );
    }
  };

  return (
    <div className="fv ad">
      <aside className="fv-sidebar">
        <div className="fv-sidetop">
          <div className="ad-brand">Collage-Team</div>
          <div className="ad-scope">
            <span className="ad-badge">Admin</span> Whole platform
          </div>
          <nav className="fv-nav" aria-label="Admin">
            {nav.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`fv-navbtn${navOn(n.id) ? " on" : ""}`}
                aria-current={navOn(n.id) ? "page" : undefined}
                onClick={() => go(n.id)}
              >
                <FIcon name={n.icon} size={17} />
                <span>{n.label}</span>
                {n.count !== undefined ? <span className="ad-navcount">{n.count}</span> : null}
              </button>
            ))}
          </nav>
        </div>
        <div className="fv-sidefoot">
          <span className="fv-email" title={account}>
            {account}
          </span>
          <button type="button" className="fv-btn outline sm fv-signout" onClick={() => void onSignOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="fv-main">{body()}</div>
    </div>
  );
}
