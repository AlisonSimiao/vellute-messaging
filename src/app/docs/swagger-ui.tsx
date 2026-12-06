"use client";

import dynamic from "next/dynamic";
import "swagger-ui-react/swagger-ui.css";

type SwaggerUIProps = {
  spec: object;
  deepLinking?: boolean;
  docExpansion?: "list";
};

const SwaggerUI = dynamic<SwaggerUIProps>(() => import("swagger-ui-react"), {
  ssr: false,
  loading: () => <p>Carregando documentação da API...</p>,
});

export default function SwaggerDocs({ spec }: { spec: object }) {
  return <SwaggerUI spec={spec} deepLinking docExpansion="list" />;
}
