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
import { type Todo, useDeleteTodoMutation } from "../api";

export function DeleteTodoDialog({
  todo,
  open,
  onOpenChange,
  onDeleted,
}: {
  todo: Pick<Todo, "id" | "title">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  const { mutate: deleteTodo, isPending } = useDeleteTodoMutation();

  const handleConfirm = () => {
    deleteTodo(todo.id, {
      onSuccess: () => {
        toast.success(t("todos.toast.deleted", { title: todo.title }));
        onOpenChange(false);
        onDeleted?.();
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("todos.delete.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("todos.delete.description", { title: todo.title })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>
            {t("common.actions.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isPending}
            onClick={handleConfirm}
          >
            {t("common.actions.delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
