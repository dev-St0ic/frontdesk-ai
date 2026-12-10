import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-2xl font-bold text-white">Page Not Found</h1>
      <Link
        href="/"
        className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950"
      >
        Back to FrontDesk AI
      </Link>
    </div>
  );
}
