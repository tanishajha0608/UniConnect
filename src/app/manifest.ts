import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "UniConnect: split rides with UCR students",
    short_name: "UniConnect",
    description: "Find UCR students going your way and split the Uber, Lyft or gas.",
    start_url: "/trips",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#1d4ed8",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
