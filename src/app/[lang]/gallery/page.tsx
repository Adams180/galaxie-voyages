import { notFound } from "next/navigation";
import { getDictionary, isLocale } from "@/lib/i18n";
import { galleryPageImages } from "@/lib/data";
import GalleryGrid from "@/components/GalleryGrid";
import { catalogEnabled,publicRecords } from "@/lib/platform/catalog";
import { publishedMedia } from "@/lib/platform/media";
import { list,text } from "@/lib/platform/public-site";

export default async function GalleryPage({
  params,
}: PageProps<"/[lang]/gallery">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const dict = await getDictionary(lang);
  const g = dict.gallery;
  const albums = await publicRecords("gallery");
  const images = await publishedMedia([...new Set(albums.flatMap(({data})=>[...list(data.images),...(typeof data.cover==="string"?[data.cover]:[])]))]).catch(()=>[]);

  return (
    <>
      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(900px 400px at 80% 0%, #1a3a6e, transparent), linear-gradient(180deg, #0a172d, #060b16)",
          }}
        />
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-32 sm:px-6">
          <h1
            data-reveal
            className="text-3xl font-black tracking-tight text-white sm:text-4xl"
          >
            {g.pageTitle}
          </h1>
          <p
            data-reveal
            style={{ "--reveal-delay": "90ms" } as React.CSSProperties}
            className="mt-3 max-w-2xl text-slate-300"
          >
            {g.pageSubtitle}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        {catalogEnabled() ? albums.map((album)=>{
          const options=[...new Set([String(album.data.cover??""),...list(album.data.images)])];
          const ordered=options.flatMap((id)=>images.find((asset)=>asset.id===id)??[]);
          return <section key={album.id} className="mb-10">
            <h2 className="mb-2 text-2xl font-bold">{text(album.data,"Title",lang)}</h2>
            <p className="mb-4 text-muted">{text(album.data,"Body",lang)}</p>
            <GalleryGrid images={ordered.map((asset)=>asset.url)} thumbnails={ordered.map((asset)=>asset.thumb_url)} alt={String(album.data[lang+"Alt"]??text(album.data,"Title",lang))} lang={lang}/>
          </section>;
        }):<GalleryGrid images={galleryPageImages} lang={lang} />}
      </section>
    </>
  );
}
