import { useEffect, useState, type FormEvent } from "react";
import type { DownloadInfo } from "@hapax/shared/api";
import { Progress } from "../components/Progress";
import { Button, FormControlLabel, Heading, InputText, Link, NotificationBanner, ProgressIndicator } from "lav-react";
import { ApiRequestError, consumeDownload, getDownload } from "../lib/api";
import {
	decryptMeta,
	decryptStream,
	deriveKeys,
	unwrapSecret,
	type FileMeta,
	type Keys,
} from "../lib/crypto";
import { parseFragment } from "../lib/fragment";
import { formatBytes, formatDateTime } from "../lib/format";

type Phase =
	| { kind: "loading" }
	| { kind: "invalid_link" }
	| { kind: "not_found" }
	| { kind: "gone" }
	| { kind: "failed"; message: string }
	| { kind: "password"; info: DownloadInfo; error: string; checking: boolean }
	| { kind: "ready"; info: DownloadInfo; keys: Keys; meta: FileMeta }
	| { kind: "downloading"; ratio: number; meta: FileMeta }
	| { kind: "done"; meta: FileMeta };

function saveBlob(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Unavailable({ title, message }: { title: string; message: string }) {
	return (
		<>
			<Heading headingLevel={1} size={28}>ファイルを受け取る</Heading>
			<NotificationBanner closeButton={false} variant="error" heading={title}>
				<p>{message}</p>
				<p>
					<Link href="/">自分でファイルを送る場合はこちら</Link>
				</p>
			</NotificationBanner>
		</>
	);
}

async function open(secret: Uint8Array<ArrayBuffer>, info: DownloadInfo): Promise<Phase> {
	const keys = await deriveKeys(secret);
	const meta = await decryptMeta(keys.meta, info.meta).catch(() => null);
	if (!meta) return { kind: "invalid_link" };
	return { kind: "ready", info, keys, meta };
}

export function ReceivePage({ id }: { id: string }) {
	const [fragment] = useState(() => parseFragment(window.location.hash));
	const [phase, setPhase] = useState<Phase>(
		fragment ? { kind: "loading" } : { kind: "invalid_link" },
	);
	const [password, setPassword] = useState("");

	useEffect(() => {
		if (!fragment) return;
		(async () => {
			try {
				const info = await getDownload(id);
				if (fragment.kind === "password") {
					setPhase({ kind: "password", info, error: "", checking: false });
				} else {
					setPhase(await open(fragment.secret, info));
				}
			} catch (e) {
				if (e instanceof ApiRequestError && e.status === 404) setPhase({ kind: "not_found" });
				else if (e instanceof ApiRequestError && e.status === 410) setPhase({ kind: "gone" });
				else setPhase({ kind: "failed", message: "時間をおいて画面を再読み込みしてください。" });
			}
		})();
	}, [id, fragment]);

	async function submitPassword(e: FormEvent, info: DownloadInfo) {
		e.preventDefault();
		if (fragment?.kind !== "password" || (phase.kind === "password" && phase.checking)) return;
		setPhase({ kind: "password", info, error: "", checking: true });
		try {
			const secret = await unwrapSecret(fragment.wrapped, password);
			setPhase(await open(secret, info));
		} catch {
			setPhase({ kind: "password", info, error: "パスワードが違います。", checking: false });
		}
	}

	async function download(info: DownloadInfo, keys: Keys, meta: FileMeta) {
		setPhase({ kind: "downloading", ratio: 0, meta });
		try {
			const { downloadUrl } = await consumeDownload(id);
			const res = await fetch(downloadUrl);
			if (!res.ok || !res.body) throw new Error("fetch_failed");
			const blob = await decryptStream(keys.content, res.body, info.size, (ratio) =>
				setPhase({ kind: "downloading", ratio, meta }),
			);
			saveBlob(new Blob([blob], { type: meta.type }), meta.name);
			setPhase({ kind: "done", meta });
		} catch (e) {
			if (e instanceof ApiRequestError && e.status === 410) setPhase({ kind: "gone" });
			else
				setPhase({
					kind: "failed",
					message: "ダウンロードまたは復号に失敗しました。送った人に URL を発行し直してもらってください。",
				});
		}
	}

	switch (phase.kind) {
		case "loading":
			return <ProgressIndicator label="読み込み中" />;
		case "invalid_link":
			return (
				<Unavailable
					title="URL が正しくありません"
					message="URL の # 以降が欠けているか、書き換えられています。送った人から届いた URL を全部コピーして開いてください。"
				/>
			);
		case "not_found":
			return (
				<Unavailable
					title="ファイルが見つかりません"
					message="すでに削除されたか、URL が間違っています。送った人に確認してください。"
				/>
			);
		case "gone":
			return (
				<Unavailable
					title="ファイルは削除されました"
					message="保存期間を過ぎたか、ダウンロードできる回数に達しました。送った人にもう一度送ってもらってください。"
				/>
			);
		case "failed":
			return <Unavailable title="エラーが発生しました" message={phase.message} />;
		case "password":
			return (
				<>
					<Heading headingLevel={1} size={28}>ファイルを受け取る</Heading>
					<form onSubmit={(e) => submitPassword(e, phase.info)} noValidate>
						<FormControlLabel label="パスワード" error={phase.error}>
							<InputText
								type="password"
								autoComplete="off"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
							/>
						</FormControlLabel>
						<Button size="lg" variant="solid-fill" type="submit" disabled={phase.checking}>
							{phase.checking ? "確認しています" : "開く"}
						</Button>
					</form>
				</>
			);
	}

	const meta = phase.meta;
	return (
		<>
			<Heading headingLevel={1} size={28}>ファイルを受け取る</Heading>
			<dl>
				<dt>ファイル名</dt>
				<dd>{meta.name}</dd>
				<dt>サイズ</dt>
				<dd>{formatBytes(meta.size)}</dd>
				{phase.kind === "ready" && (
					<>
						<dt>残りの回数</dt>
						<dd>{phase.info.remaining}回</dd>
						<dt>削除される日時</dt>
						<dd>{formatDateTime(phase.info.expiresAt)}</dd>
					</>
				)}
			</dl>

			{phase.kind === "ready" && (
				<Button
					size="lg"
					variant="solid-fill"
					type="button"
					onClick={() => download(phase.info, phase.keys, phase.meta)}
				>
					ダウンロード
				</Button>
			)}
			{phase.kind === "downloading" && <Progress label="受信して復号しています" ratio={phase.ratio} />}
			{phase.kind === "done" && (
				<NotificationBanner closeButton={false} variant="success" heading="ダウンロードしました">
					保存先のフォルダを確認してください。
				</NotificationBanner>
			)}
		</>
	);
}
