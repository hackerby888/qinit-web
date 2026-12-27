import { CliSection, Features, Footer, Hero, IdeSection, Nav, Path } from "./sections";

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      <Nav />
      <main>
        <Hero />
        <CliSection />
        <IdeSection />
        <Features />
        <Path />
      </main>
      <Footer />
    </div>
  );
}
