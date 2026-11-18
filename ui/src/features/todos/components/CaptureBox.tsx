import { ImagePlusIcon, Loader2Icon, SendIcon, XIcon } from "lucide-react";
import { type ClipboardEvent, type DragEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useCaptureTodoMutation } from "../api";

// Mirror the API's limits so a bad paste is caught before uploading.
const MAX_IMAGES = 10;
const MAX_IMAGE_MB = 10;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

interface Pasted {
  file: File;
  /** An object URL for the thumbnail; revoked when the image is removed or sent. */
  url: string;
}

/**
 * The Claude-style capture box: type or paste text, paste or drop screenshots, ⌘↵ to add.
 * With "Let Claude write it" on, the todo appears as a draft that a background job fills in.
 */
export function CaptureBox() {
  const { t } = useTranslation();
  const { mutate: capture, isPending } = useCaptureTodoMutation();
  const [text, setText] = useState("");
  const [images, setImages] = useState<Pasted[]>([]);
  const [useClaude, setUseClaude] = useState(true);
  const [dragging, setDragging] = useState(false);
  const switchId = useId();

  const addFiles = (files: File[]) => {
    const accepted: Pasted[] = [];
    for (const file of files) {
      if (!IMAGE_TYPES.includes(file.type)) {
        toast.error(t("todos.capture.not_image", { name: file.name }));
      } else if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
        toast.error(
          t("todos.capture.too_big", { name: file.name, mb: MAX_IMAGE_MB }),
        );
      } else {
        accepted.push({ file, url: URL.createObjectURL(file) });
      }
    }
    setImages((prev) => {
      const room = MAX_IMAGES - prev.length;
      if (accepted.length > room) {
        toast.error(t("todos.capture.too_many", { count: MAX_IMAGES }));
        for (const extra of accepted.slice(room))
          URL.revokeObjectURL(extra.url);
      }
      return [...prev, ...accepted.slice(0, Math.max(room, 0))];
    });
  };

  const removeImage = (url: string) =>
    setImages((prev) => {
      URL.revokeObjectURL(url);
      return prev.filter((p) => p.url !== url);
    });

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return; // plain text pastes as usual
    event.preventDefault();
    addFiles(files);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    addFiles([...event.dataTransfer.files]);
  };

  const canSend = !isPending && (text.trim() !== "" || images.length > 0);
  const submit = () => {
    if (!canSend) return;
    capture(
      { text, images: images.map((p) => p.file), useClaude },
      {
        onSuccess: (todo) => {
          toast.success(
            todo.status === "draft"
              ? t("todos.toast.drafting")
              : t("todos.toast.added", { title: todo.title }),
          );
          setText("");
          setImages((prev) => {
            for (const p of prev) URL.revokeObjectURL(p.url);
            return [];
          });
        },
      },
    );
  };

  return (
    <Card
      className={cn(
        "gap-3 p-3 transition-colors",
        dragging && "border-primary ring-1 ring-primary/40",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <Textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onPaste={handlePaste}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={
          dragging
            ? t("todos.capture.drop_hint")
            : t("todos.capture.placeholder")
        }
        rows={3}
        disabled={isPending}
        className="min-h-20 resize-y border-0 bg-transparent p-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
      />

      {images.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {images.map((p) => (
            <li key={p.url} className="relative">
              <img
                src={p.url}
                alt={p.file.name}
                className="size-16 rounded-md border object-cover"
              />
              <button
                type="button"
                onClick={() => removeImage(p.url)}
                aria-label={t("todos.capture.remove_image", {
                  name: p.file.name,
                })}
                className="absolute -top-1.5 -right-1.5 rounded-full border bg-background p-0.5 text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ImagePlusIcon className="size-4" />
          {images.length
            ? t("todos.capture.image_count", { count: images.length })
            : null}
          <input
            type="file"
            accept={IMAGE_TYPES.join(",")}
            multiple
            className="sr-only"
            onChange={(event) => {
              addFiles([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
        </label>
        <div
          className="flex items-center gap-2 text-xs text-muted-foreground"
          title={t("todos.capture.use_claude_hint")}
        >
          <Switch
            id={switchId}
            checked={useClaude}
            onCheckedChange={setUseClaude}
            disabled={isPending}
          />
          <label htmlFor={switchId}>{t("todos.capture.use_claude")}</label>
        </div>
        <Button
          size="sm"
          className="ml-auto"
          disabled={!canSend}
          onClick={submit}
        >
          {isPending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
          {isPending ? t("todos.capture.adding") : t("todos.capture.add")}
        </Button>
      </div>
    </Card>
  );
}
