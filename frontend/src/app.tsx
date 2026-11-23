export function App() {
  return (
    <main class="brand">
      <picture>
        <source srcset={`${import.meta.env.BASE_URL}logo-dark.svg`} media="(prefers-color-scheme: dark)" />
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width="96" height="96" />
      </picture>
      <h1>
        Bet<span class="friends">Friends</span>
      </h1>
    </main>
  );
}
