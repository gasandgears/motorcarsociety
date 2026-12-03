import type { Metadata } from "next";
import { openCarShare } from "@/lib/registry-share";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Private vehicle invitation | Motorcar Society",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function CarSharePage({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ response?: string }>;
}) {
  const { token } = await params;
  const share = await openCarShare(token);
  return <main className="min-h-screen bg-[#101211] px-5 py-12 text-white sm:py-20">
    <article className="mx-auto max-w-3xl rounded-2xl border border-white/12 bg-[#181a19] p-6 sm:p-10">
      <p className="eyebrow">Motorcar Society · Private Registry</p>
      {share ? <>
        <h1 className="mt-5 font-display text-4xl sm:text-6xl">{[share.car.year, share.car.make, share.car.model].join(" ")}</h1>
        {share.heroId && <img alt="Shared vehicle" src={`/api/car-share/${token}/photo`} className="mt-7 max-h-[57vh] w-full rounded-xl object-contain" />}
        {share.car.short_description && <p className="mt-7 whitespace-pre-line leading-7 text-white/75">{share.car.short_description}</p>}
        {(share.car.exterior_color || share.car.body_style || share.car.vin) && <dl className="mt-6 grid grid-cols-1 gap-4 rounded-lg border border-white/15 p-4 sm:grid-cols-2">
          {share.car.exterior_color && <div><dt className="text-sm text-white/60">Exterior</dt><dd>{share.car.exterior_color}</dd></div>}
          {share.car.body_style && <div><dt className="text-sm text-white/60">Body style</dt><dd>{share.car.body_style}</dd></div>}
          {share.car.vin && <div><dt className="text-sm text-white/60">VIN shared by Registry staff</dt><dd className="font-mono">{share.car.vin}</dd></div>}
        </dl>}
        {share.response === "yes" && <p role="status" className="mt-6 text-[#d9c498]">Your interest is recorded. This link stays open.</p>}
        {(await searchParams).response === "retry" && <p role="alert" className="mt-6 text-red-200">Your response wasn’t saved. Please try again.</p>}
        <form method="post" action={`/api/car-share/${token}/respond`} className="mt-8 flex flex-wrap gap-3">
          {share.response !== "yes" && <button name="decision" value="yes" className="min-h-12 rounded-lg bg-[var(--gold)] px-5 font-semibold text-black">Confirm interest</button>}
          <button name="decision" value="no" className="min-h-12 rounded-lg border border-white/35 px-5 font-semibold">Not interested</button>
        </form>
        <p className="mt-5 text-sm leading-6 text-white/60">You can leave without responding. Choosing Not interested closes this link.</p>
      </> : <>
        <h1 className="mt-5 font-display text-4xl sm:text-6xl">This link is no longer active</h1>
        <p className="mt-5 text-white/70">The car is no longer available through this invitation.</p>
      </>}
      <a href="/signin?mode=register" className="mt-8 inline-block min-h-12 rounded-lg border border-white/30 px-5 py-3 text-sm font-semibold text-[var(--gold-light)]">Become a member</a>
    </article>
  </main>;
}
