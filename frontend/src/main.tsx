import { render } from "preact";
import { App } from "./app";
import "./styles/theme.css";
import "./styles/access.css";

render(<App />, document.getElementById("app")!);
