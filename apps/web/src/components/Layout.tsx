import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";

export function Layout({ children }: { children: ReactNode }) {
	return (
		<>
			<header className="site-header">
				<div className="container">
					<a href="/">hapax</a>
					<ThemeToggle />
				</div>
			</header>
			<main className="container">{children}</main>
		</>
	);
}
