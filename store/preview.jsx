import React from "react";
import { createRoot } from "react-dom/client";
import Store from "./app/Store";
import products from "./lib/snapshot.json";
import { catalogue } from "./lib/catalog";
createRoot(document.getElementById("root")).render(
  <Store products={catalogue(products, {}, "/catalog")} />,
);
