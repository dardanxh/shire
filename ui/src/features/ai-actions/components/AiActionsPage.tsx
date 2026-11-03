import { useNavigate } from "@tanstack/react-router";
import { BotIcon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  CardColumnsSelect,
  useCardColumns,
} from "@/components/shared/CardColumns";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { extractErrorMessage } from "@/lib/api";
import { isInFlight, useAiActionsQuery } from "../api";
import { AiActionCard } from "./AiActionCard";
import { AiActionFormDialog } from "./AiActionFormDialog";
import { RunAllAiActionsDialog } from "./RunAllAiActionsDialog";
import { RunnerBanner } from "./RunnerBanner";

/** Every AI action as a card: run it, see when it runs next, open its latest report. */
export function AiActionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: actions, isPending, isError, error } = useAiActionsQuery();
  const [gridClass, columns, setColumns] = useCardColumns();
  const [creating, setCreating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Ids ticked for "Refresh selected". Read through `selected` below, so a deleted action drops
  // out on its own.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selected = actions?.filter((a) => picked.has(a.id)) ?? [];
  const targets = selected.length ? selected : (actions ?? []);
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t("ai_actions.title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {t("ai_actions.desc")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CardColumnsSelect
            columns={columns}
            onChange={setColumns}
            label={t("common.cards.per_row")}
            autoLabel={t("common.cards.auto")}
          />
          {selected.length ? (
            <Button variant="ghost" onClick={() => setPicked(new Set())}>
              <XIcon />
              {t("ai_actions.run_all.clear")}
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={!targets.length || targets.every(isInFlight)}
            onClick={() => setRefreshing(true)}
          >
            <RefreshCwIcon />
            {selected.length
              ? t("ai_actions.run_all.button_selected", {
                  count: selected.length,
                })
              : t("ai_actions.run_all.button")}
          </Button>
          <Button onClick={() => setCreating(true)}>
            <PlusIcon />
            {t("ai_actions.new")}
          </Button>
        </div>
      </div>

      <RunnerBanner />

      {isPending ? (
        <div className={gridClass}>
          {["a", "b", "c", "d"].map((k) => (
            <Skeleton key={k} className="h-48 rounded-xl" />
          ))}
        </div>
      ) : null}

      {isError ? (
        <p className="text-sm text-destructive">
          {t("ai_actions.load_error", { message: extractErrorMessage(error) })}
        </p>
      ) : null}

      {actions && actions.length === 0 ? (
        <Card className="items-center gap-3 p-10 text-center">
          <BotIcon className="size-8 text-muted-foreground" />
          <p className="font-medium">{t("ai_actions.empty.title")}</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {t("ai_actions.empty.body")}
          </p>
          <Button onClick={() => setCreating(true)}>
            <PlusIcon />
            {t("ai_actions.new")}
          </Button>
        </Card>
      ) : null}

      {actions && actions.length > 0 ? (
        <div className={gridClass}>
          {actions.map((action) => (
            <AiActionCard
              key={action.id}
              action={action}
              selected={picked.has(action.id)}
              onSelectedChange={(on) => toggle(action.id, on)}
            />
          ))}
        </div>
      ) : null}

      <RunAllAiActionsDialog
        actions={targets}
        selected={selected.length > 0}
        open={refreshing}
        onOpenChange={setRefreshing}
        onDone={() => setPicked(new Set())}
      />
      <AiActionFormDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={(saved) =>
          navigate({ to: "/ai-actions/$id", params: { id: saved.id } })
        }
      />
    </div>
  );
}
