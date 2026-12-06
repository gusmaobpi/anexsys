import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase() ?? "";
  if (host === "credenciamento.anexsys.com.br" && (request.nextUrl.pathname === "/" || request.nextUrl.pathname === "")) {
    return NextResponse.rewrite(new URL("/credenciamento", request.url));
  }
  if (host === "meu.anexsys.com.br") {
    const code = request.nextUrl.pathname.split("/").filter(Boolean)[0];
    if (code && !code.includes(".")) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("estabelecimento", code);
      return NextResponse.rewrite(url);
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next|backend-api|favicon.ico|.*\\..*).*)"],
};
