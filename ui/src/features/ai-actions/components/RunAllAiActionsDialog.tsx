import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { type AiAction, isInFlight, useRunAllAiActionsMutation } from "../api";

/**
 * Confirms before refreshing reports — every action, or only the selected ones — since each run
 * spends a Claude session.
 */
export function RunAllAiActionsDialog({
  actions,
  selected,
  open,
  onOpenChange,
  onDone,
}: {
  /** The actions that will be refreshed: all of them, or the selection. */
  actions: Pick<AiAction, "id" | "status">[];
  /** True when `actions` is a selection rather than everything. */
  selected: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const { t } = useTranslation();
  const { mutate: runAll, isPending } = useRunAllAiActionsMutation();
  const busy = actions.filter(isInFlight).length;
  const toRun = actions.length - busy;

  const handleConfirm = () => {
    runAll(selected ? actions.map((a) => a.id) : undefined, {
      onSuccess: (result) => {
        toast.success(t("ai_actions.toast.run_all", { count: result.queued }));
        onOpenChange(false);
        onDone?.();
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {selected
              ? t("ai_actions.run_all.title_selected", { count: toRun })
              : t("ai_actions.run_all.title")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {selected
              ? t("ai_actions.run_all.description_selected", { count: toRun })
              : t("ai_actions.run_all.description", { count: toRun })}
            {busy > 0
              ? ` ${t("ai_actions.run_all.busy", { count: busy })}`
              : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>
            {t("common.actions.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={isPending || toRun === 0}
            onClick={handleConfirm}
          >
            {t("ai_actions.run_all.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
