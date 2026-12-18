import { mount } from "svelte";
import App from "./App.svelte";
import "../../dashboard/src/app.css";
import "./open.css";

mount(App, { target: document.getElementById("app")! });
