import PreviewHome from "@/components/preview/PreviewHome";
import { PREVIEW_MODE } from "@/lib/preview";
import HomeClient from "./HomeClient";

export default function Page() {
  return PREVIEW_MODE ? <PreviewHome /> : <HomeClient />;
}
