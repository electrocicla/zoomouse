import { Footer } from "./components/Footer.tsx";
import { Navbar } from "./components/Navbar.tsx";
import { AuthProvider } from "./context/AuthContext.tsx";
import { RouterProvider, useRouter } from "./context/RouterContext.tsx";
import { AuthPage } from "./pages/AuthPage.tsx";
import { DashboardPage } from "./pages/DashboardPage.tsx";
import { LandingPage } from "./pages/LandingPage.tsx";

function AppShell() {
  const { path } = useRouter();

  let page = <LandingPage />;
  if (path === "/login") {
    page = <AuthPage mode="login" />;
  } else if (path === "/register") {
    page = <AuthPage mode="register" />;
  } else if (path === "/dashboard") {
    page = <DashboardPage />;
  }

  return (
    <div className="zm-root">
      <Navbar />
      <main className="zm-main">{page}</main>
      <Footer />
    </div>
  );
}

export function App() {
  return (
    <RouterProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </RouterProvider>
  );
}
