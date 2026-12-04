import type {MetadataRoute} from "next";
export default function robots():MetadataRoute.Robots {
  return {rules:{userAgent:"*",allow:"/",disallow:["/api/","/fr/admin","/en/admin","/fr/newsroom","/en/newsroom","/fr/news/admin","/en/news/admin"]},
    sitemap:"https://www.galaxievoyages.cm/sitemap.xml"};
}
