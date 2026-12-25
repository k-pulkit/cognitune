import type { CodeAnswer } from "@/lib/codeAnswers";
import { Segmented } from "./ui";

/** An answer under its line. The class keeps it out of "code" for selections, names and guide jumps. */
export function CodeAnswerRow({ answer }: { answer: CodeAnswer }) {
  return (
    <div data-code-answer={answer.id} className="guide-note my-1 ml-10 mr-4 max-w-[720px] rounded-lg border border-accent/40 bg-accent/5 px-3 py-2 font-sans text-[13px] leading-snug">
      {answer.node}
    </div>
  );
}

/** In the pane, or in the code. */
export function WhereSwitch({ value, onChange }: { value: boolean; onChange: (inCode: boolean) => void }) {
  return (
    <span data-answers-where={value ? "code" : "pane"}>
      <Segmented value={value ? "code" : "pane"} onChange={(v) => onChange(v === "code")} options={[
        { value: "pane", label: "In pane", title: "Answers stay in their own card" },
        { value: "code", label: "In code", title: "Each answer sits under the lines it is about" },
      ]} />
    </span>
  );
}
