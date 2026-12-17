import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 p-8">
      <h1 className="text-3xl font-bold">כניסה למטפלים</h1>
      <LoginForm />
    </main>
  );
}
