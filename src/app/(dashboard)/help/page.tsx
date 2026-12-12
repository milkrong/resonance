import { PageHeader } from "@/components/page-header";
import Link from "next/link";

export const metadata = { title: "使用帮助" };

export default function HelpPage() {
  return (
    <>
      <PageHeader title="使用帮助" />
      <div className="overflow-y-auto p-6">
        <article className="mx-auto max-w-2xl space-y-7 text-sm leading-7 text-muted-foreground [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground">
          <section>
            <h2>如何生成语音？</h2>
            <p>
              在
              <Link className="underline" href="/voices">
                声音库
              </Link>
              试听并选择声音，进入
              <Link className="underline" href="/text-to-speech">
                文字转语音
              </Link>
              ，每次最多输入 5,000 个字符。含汉字的文本默认用中文朗读，其余用英语。也可以手动切换语言。
            </p>
          </section>
          <section>
            <h2>生成中的任务会扣除额度吗？</h2>
            <p>
              提交后先预留字符，生成成功才计入已用额度。标点、表情和内部空格计入字符数。排队时可取消，失败或取消后会返还预留字符。网络中断时可重试原请求，重新提交前先查看历史记录。
            </p>
          </section>
          <section>
            <h2>如何管理订阅？</h2>
            <p>
              团队管理员可在侧栏开通月度订阅、查看账单、更新支付方式或设置到期不续订。支付返回后请等待同步。已有付款记录但额度未更新时，请联系管理员核对账单，避免重复付款。历史音频仍可播放和下载。
            </p>
          </section>
          <section>
            <h2>如何创建声音？</h2>
            <p>
              订阅生效后，在声音克隆中录制或上传至少 10 秒、最大 20 MB
              的音频。仅使用本人声音或已明确获得克隆授权的样本。
            </p>
          </section>
          <section id="feedback">
            <h2>反馈问题</h2>
            <p>
              请将出现问题的时间、操作步骤和错误提示提供给团队管理员。请勿发送密钥、支付信息或私人声音样本。
            </p>
          </section>
        </article>
      </div>
    </>
  );
}
