import Store from "./Store";
import { getCatalog } from "../lib/server";
export const dynamic = "force-dynamic";
export default async function Page() {
  return <Store {...await getCatalog()} />;
}
