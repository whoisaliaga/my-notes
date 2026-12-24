"use client";

import { Image as ImageIcon, Smile, Shapes, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getAssetRepository } from "@/data/clientRepos";
import { isPkmsError } from "@/domain/errors";
import { normalizeTags } from "@/domain/text";
import type { Logo } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { ICON_NAMES, NOTEBOOK_COLORS, NOTEBOOK_ICONS, NotebookLogo } from "./NotebookLogo";
import { useAssetUrl } from "@/editor/useAssetUrl";
import { BookOpen } from "lucide-react";

type LogoMode = Logo["type"];

export function NotebookDialog({ notebookId }: { notebookId?: string }) {
  const notebooks = useWorkspace((s) => s.notebooks);
  const setDialog = useWorkspace((s) => s.setDialog);
  const createNotebook = useWorkspace((s) => s.createNotebook);
  const updateNotebook = useWorkspace((s) => s.updateNotebook);
  const existing = notebookId ? notebooks.find((n) => n.id === notebookId) : undefined;

  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [category, setCategory] = useState(existing?.category ?? "");
  const [color, setColor] = useState(existing?.color ?? NOTEBOOK_COLORS[0]);
  const [tags, setTags] = useState<string[]>(existing?.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [favorite, setFavorite] = useState(existing?.favorite ?? false);
  const [logoMode, setLogoMode] = useState<LogoMode>(existing?.logo.type ?? "icon");
  const [iconName, setIconName] = useState(existing?.logo.type === "icon" ? existing.logo.name : "book-open");
  const [emoji, setEmoji] = useState(existing?.logo.type === "emoji" ? existing.logo.value : "📘");
  const [coverAssetId, setCoverAssetId] = useState<string | null>(existing?.coverAssetId ?? null);
  const [logoAssetId, setLogoAssetId] = useState<string | null>(
    existing?.logo.type === "image" ? existing.logo.assetId : null,
  );
  const [pendingCover, setPendingCover] = useState<File | null>(null);
  const [pendingCoverUrl, setPendingCoverUrl] = useState<string | null>(null);
  const [pendingLogoUrl, setPendingLogoUrl] = useState<string | null>(null);
  const [pendingLogo, setPendingLogo] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const existingCoverUrl = useAssetUrl(coverAssetId && !pendingCover ? coverAssetId : null);
  const existingLogoUrl = useAssetUrl(logoAssetId && !pendingLogo ? logoAssetId : null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setDialog]);

  const chooseCover = (file: File | null): void => {
    if (!file) return;
    if (pendingCoverUrl) URL.revokeObjectURL(pendingCoverUrl);
    setPendingCover(file);
    setPendingCoverUrl(URL.createObjectURL(file));
    setCoverAssetId(null);
  };

  const chooseLogo = (file: File | null): void => {
    if (!file) return;
    if (pendingLogoUrl) URL.revokeObjectURL(pendingLogoUrl);
    setPendingLogo(file);
    setPendingLogoUrl(URL.createObjectURL(file));
    setLogoAssetId(null);
  };

  const clearCover = (): void => {
    if (pendingCoverUrl) URL.revokeObjectURL(pendingCoverUrl);
    setPendingCover(null);
    setPendingCoverUrl(null);
    setCoverAssetId(null);
  };

  const clearLogo = (): void => {
    if (pendingLogoUrl) URL.revokeObjectURL(pendingLogoUrl);
    setPendingLogo(null);
    setPendingLogoUrl(null);
    setLogoAssetId(null);
  };

  const coverPreview = pendingCover ? pendingCoverUrl : existingCoverUrl;
  const logoPreview = pendingLogo ? pendingLogoUrl : existingLogoUrl;

  const submit = async (): Promise<void> => {
    setError(null);
    if (!title.trim()) {
      setError("Title is required");
      return;
    }
    setSaving(true);
    try {
      const finalTags = normalizeTags([...tags, ...tagInput.split(",").map((t) => t.trim()).filter(Boolean)]);
      const logo: Logo =
        logoMode === "image"
          ? { type: "image", assetId: logoAssetId ?? "pending" }
          : logoMode === "emoji"
            ? { type: "emoji", value: emoji.trim() || "📘" }
            : { type: "icon", name: iconName };

      let id = notebookId;
      if (!id) {
        const created = await createNotebook({
          title: title.trim(),
          description: description.trim(),
          category: category.trim() || null,
          color,
          tags: finalTags,
          favorite,
          logo: logoMode === "image" ? { type: "icon", name: iconName } : logo,
        });
        id = created.id;
      }

      const assets = getAssetRepository();
      let resolvedCover = coverAssetId;
      let resolvedLogoAssetId = logoAssetId;
      if (pendingCover) {
        const asset = await assets.putAsset({ notebookId: id, file: pendingCover, name: pendingCover.name || "cover.png" });
        resolvedCover = asset.id;
      }
      if (pendingLogo) {
        const asset = await assets.putAsset({ notebookId: id, file: pendingLogo, name: pendingLogo.name || "logo.png" });
        resolvedLogoAssetId = asset.id;
      }

      let finalLogo: Logo;
      if (logoMode === "image") {
        if (!resolvedLogoAssetId) throw new Error("Choose a logo image or pick an emoji/icon");
        finalLogo = { type: "image", assetId: resolvedLogoAssetId };
      } else if (logoMode === "emoji") {
        finalLogo = { type: "emoji", value: emoji.trim() || "📘" };
      } else {
        finalLogo = { type: "icon", name: iconName };
      }

      await updateNotebook(id, {
        title: title.trim(),
        description: description.trim(),
        category: category.trim() || null,
        color,
        tags: finalTags,
        favorite,
        coverAssetId: resolvedCover,
        logo: finalLogo,
      });
      setDialog(null);
    } catch (err) {
      setError(isPkmsError(err) ? err.message : err instanceof Error ? err.message : "Could not save notebook");
    } finally {
      setSaving(false);
    }
  };

  const addTag = (): void => {
    const incoming = tagInput.split(",").map((t) => t.trim()).filter(Boolean);
    if (incoming.length > 0) setTags(normalizeTags([...tags, ...incoming]));
    setTagInput("");
  };

  const inputClass = "w-full rounded-md border border-app bg-app px-2 py-1.5 text-sm outline-none focus:border-[color:var(--accent)]";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={notebookId ? "Edit notebook" : "New notebook"}
        className="thin-scroll max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-app bg-panel p-5 shadow-pop"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{notebookId ? "Edit notebook" : "New notebook"}</h2>
          <button type="button" aria-label="Close" className="rounded p-1 hover:bg-hover" onClick={() => setDialog(null)}>
            <X size={16} />
          </button>
        </div>

        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div>
            <label className="block text-xs font-medium text-muted" htmlFor="nb-title">
              Title *
            </label>
            <input
              id="nb-title"
              ref={titleRef}
              className={`${inputClass} mt-1`}
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Linux Fundamentals"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted" htmlFor="nb-category">
                Category
              </label>
              <input
                id="nb-category"
                className={`${inputClass} mt-1`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Operating Systems"
              />
            </div>
            <div>
              <span className="block text-xs font-medium text-muted">Color</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {NOTEBOOK_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    aria-pressed={color === c}
                    className={`h-5 w-5 rounded-full border-2 ${color === c ? "border-[color:var(--text)]" : "border-transparent"}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted" htmlFor="nb-desc">
              Description
            </label>
            <textarea
              id="nb-desc"
              className={`${inputClass} mt-1 min-h-16`}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Course notes, commands and labs"
            />
          </div>

          <fieldset>
            <legend className="text-xs font-medium text-muted">Logo</legend>
            <div className="mt-1.5 flex gap-1 rounded-md border border-app p-1 text-xs w-fit">
              {(
                [
                  ["icon", "Icon", Shapes],
                  ["emoji", "Emoji", Smile],
                  ["image", "Image", ImageIcon],
                ] as const
              ).map(([mode, label, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={logoMode === mode}
                  className={`flex items-center gap-1 rounded px-2 py-1 ${logoMode === mode ? "bg-active" : "hover:bg-hover"}`}
                  onClick={() => setLogoMode(mode)}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-app bg-panel-2">
                {logoMode === "image" ? (
                  logoPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoPreview} alt="Logo preview" className="h-8 w-8 rounded object-cover" />
                  ) : (
                    <ImageIcon size={16} className="text-muted" />
                  )
                ) : logoMode === "emoji" ? (
                  <span aria-hidden>{emoji || "📘"}</span>
                ) : (
                  <NotebookLogo logo={{ type: "icon", name: iconName }} size={18} />
                )}
              </div>
              {logoMode === "icon" ? (
                <div className="flex flex-wrap gap-1">
                  {ICON_NAMES.map((name) => {
                    const Icon = NOTEBOOK_ICONS[name] ?? BookOpen;
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-label={`Icon ${name}`}
                        aria-pressed={iconName === name}
                        className={`rounded border p-1.5 ${iconName === name ? "border-[color:var(--accent)] bg-active" : "border-app hover:bg-hover"}`}
                        onClick={() => setIconName(name)}
                      >
                        <Icon size={14} />
                      </button>
                    );
                  })}
                </div>
              ) : logoMode === "emoji" ? (
                <input
                  aria-label="Logo emoji"
                  className={`${inputClass} w-24`}
                  value={emoji}
                  maxLength={8}
                  onChange={(e) => setEmoji(e.target.value)}
                />
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    aria-label="Logo image file"
                    className="text-xs"
                    onChange={(e) => chooseLogo(e.target.files?.[0] ?? null)}
                  />
                  {pendingLogo || logoAssetId ? (
                    <button
                      type="button"
                      className="text-xs text-muted underline"
                      onClick={() => {
                        setPendingLogo(null);
                        setLogoAssetId(null);
                      }}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-xs font-medium text-muted">Cover image</legend>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Cover image file"
                className="text-xs"
                onChange={(e) => chooseCover(e.target.files?.[0] ?? null)}
              />
              {pendingCover || coverAssetId ? (
                <button
                  type="button"
                  className="text-xs text-muted underline"
                  onClick={() => {
                    setPendingCover(null);
                    setCoverAssetId(null);
                  }}
                >
                  Remove
                </button>
              ) : null}
            </div>
            {coverPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverPreview} alt="Cover preview" className="mt-2 h-20 w-full rounded-md object-cover" />
            ) : null}
          </fieldset>

          <div>
            <label className="block text-xs font-medium text-muted" htmlFor="nb-tags">
              Tags
            </label>
            <div className="mt-1 flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span key={tag} className="flex items-center gap-1 rounded-full bg-panel-2 px-2 py-0.5 text-xs">
                  {tag}
                  <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => setTags(tags.filter((t) => t !== tag))}>
                    ×
                  </button>
                </span>
              ))}
            </div>
            <input
              id="nb-tags"
              className={`${inputClass} mt-1`}
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  addTag();
                }
              }}
              onBlur={addTag}
              placeholder="linux, bash (Enter or comma to add)"
            />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
            Favorite
          </label>

          {error ? (
            <p role="alert" className="rounded-md border border-[color:var(--danger)] px-2 py-1.5 text-xs text-[color:var(--danger)]">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover" onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Saving…" : notebookId ? "Save changes" : "Create notebook"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
