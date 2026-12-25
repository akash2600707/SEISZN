import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Store from "./app/PublicStore";
import snapshot from "./lib/snapshot.json";
import { catalogue } from "./lib/catalog";
import { inventory, api } from "./lib/live";
import Dispatch from "./app/Dispatch";
function Live() {
  const [products, setProducts] = useState(() => catalogue(snapshot));
  const [config, settings] = useState({});
  const [fresh, mark] = useState(false);
  const refresh = React.useCallback(async () => {
    const [catalog, status] = await Promise.allSettled([inventory(), api()]);
    if (catalog.status === "fulfilled") {
      setProducts(catalogue(catalog.value));
      mark(true);
    } else mark(false);
    settings(status.status === "fulfilled" ? status.value : {});
  }, []);
  useEffect(() => {
    refresh();
    const update = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(update, 45000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh]);
  return (
    <Store
      products={products}
      live={!!config.cod && fresh}
      online={!!config.prepaid && fresh}
      refresh={refresh}
    />
  );
}
createRoot(document.getElementById("root")).render(
  /^\/(admin|dispatch)(\/|$)/.test(location.pathname) ? <Dispatch /> : <Live />,
);
