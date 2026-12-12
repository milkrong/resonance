"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";
import { VoiceCreateForm } from "./voice-create-form";
import { Button } from "@/components/ui/button";
import { useCheckout } from "@/features/billing/hooks/use-checkout";
import { useCallback } from "react";
import { toast } from "sonner";

interface VoiceCreateDialogProps {
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function VoiceCreateDialog({ children, open, onOpenChange }: VoiceCreateDialogProps) {
  const isMobile = useIsMobile();

  const { checkout, billing, isPending } = useCheckout();

  const handleError = useCallback(
    (message: string) => {
      if (message === "SUBSCRIPTION_REQUIRED") {
        if (!billing.data?.canManage) return toast.info("请联系组织管理员开通订阅");
        if (!billing.data.configured || !billing.data.billingEnabled)
          return toast.info("订阅服务暂不可用");
        toast.error("创建声音需要有效订阅", {
          action: {
            label: "订阅",
            onClick: () => checkout(),
          },
        });
      } else {
        toast.error(message);
      }
    },
    [checkout, billing.data],
  );

  const plan = billing.data;
  const gate = billing.isPending ? (
    <p role="status">正在检查订阅…</p>
  ) : billing.isError || !plan ? (
    <Button onClick={() => billing.refetch()}>重新检查订阅</Button>
  ) : plan.hasActiveSubscription ? null : !plan.canManage ? (
    <p>创建声音需要有效订阅，请联系组织管理员。</p>
  ) : !plan.configured || !plan.billingEnabled ? (
    <p>订阅服务暂不可用，仍可试听现有声音。</p>
  ) : (
    <Button disabled={isPending} onClick={checkout}>
      管理团队订阅以创建声音
    </Button>
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        {children && <DrawerTrigger asChild>{children}</DrawerTrigger>}
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>创建自定义语音</DrawerTitle>
            <DrawerDescription>上传或录制音频样本，将新语音添加到您的语音库。</DrawerDescription>
          </DrawerHeader>
          {gate ? (
            <DrawerFooter>{gate}</DrawerFooter>
          ) : (
            <VoiceCreateForm
              scrollable
              onError={handleError}
              footer={(submit) => (
                <DrawerFooter>
                  {submit}
                  <DrawerClose asChild>
                    <Button variant="outline">取消</Button>
                  </DrawerClose>
                </DrawerFooter>
              )}
            />
          )}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle>创建自定义语音</DialogTitle>
          <DialogDescription>上传或录制音频样本，将新语音添加到您的语音库。</DialogDescription>
        </DialogHeader>
        {gate ?? <VoiceCreateForm onError={handleError} />}
      </DialogContent>
    </Dialog>
  );
}
