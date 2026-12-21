import { Fragment } from "react";
import { numberRuns } from "@/lib/numberRuns";
import { Ltr } from "./Ltr";

/**
 * A seller's text with its prices and phone numbers kept left to right inside
 * Arabic: « الثمن 45 000 دينار » no longer reads « 000 45 ». See
 * lib/numberRuns.ts. A text without Arabic comes out as it went in.
 */
export function LtrNumbers({ text }: { text: string }) {
  const pieces = numberRuns(text);
  if (pieces.length === 1 && !pieces[0].ltr) return <>{text}</>;
  return (
    <>
      {pieces.map((p, i) => (p.ltr ? <Ltr key={i}>{p.text}</Ltr> : <Fragment key={i}>{p.text}</Fragment>))}
    </>
  );
}
