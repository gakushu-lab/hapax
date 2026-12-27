import { Heading, Link } from "lav-react";

export function NotFoundPage() {
	return (
		<>
			<Heading headingLevel={1} size={28}>ページが見つかりません</Heading>
			<p>
				<Link href="/">ファイルを送る画面へ移動する</Link>
			</p>
		</>
	);
}
