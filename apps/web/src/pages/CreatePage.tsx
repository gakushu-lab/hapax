import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useCallback, useState, type FormEvent } from "react";
import { MAX_SIZE } from "@hapax/shared/api";
import { Progress } from "../components/Progress";
import { Turnstile } from "../components/Turnstile";
import { Button, FileUpload, FormControlLabel, Heading, InputText, Link, NotificationBanner, Select } from "lav-react";
import { ApiRequestError, completeUpload, createUpload, putBlob } from "../lib/api";
import {
	deriveKeys,
	encryptFile,
	encryptMeta,
	encryptedSize,
	generateSecret,
	wrapSecret,
} from "../lib/crypto";
import { buildFragment } from "../lib/fragment";
import { formatBytes } from "../lib/format";

const EXPIRES_OPTIONS = [
	{ value: 60 * 60, label: "1時間" },
	{ value: 24 * 60 * 60, label: "1日" },
	{ value: 3 * 24 * 60 * 60, label: "3日" },
	{ value: 7 * 24 * 60 * 60, label: "7日" },
];
const DOWNLOAD_OPTIONS = [1, 2, 3, 5, 10];

type Phase =
	| { kind: "input" }
	| { kind: "encrypting"; ratio: number }
	| { kind: "uploading"; ratio: number }
	| { kind: "done"; url: string }
	| { kind: "failed"; message: string };

function errorMessage(e: unknown): string {
	if (e instanceof ApiRequestError) {
		if (e.status === 429) return "短時間に送信が集中しています。1分ほど待ってから送り直してください。";
		if (e.status === 403) return "送信者の確認に失敗しました。画面を再読み込みしてから送り直してください。";
		if (e.status === 0) return "通信に失敗しました。接続を確認してから送り直してください。";
	}
	return "送信に失敗しました。時間をおいて送り直してください。";
}

export function CreatePage() {
	const [file, setFile] = useState<File | null>(null);
	const [fileError, setFileError] = useState("");
	const [expiresIn, setExpiresIn] = useState(EXPIRES_OPTIONS[1].value);
	const [maxDownloads, setMaxDownloads] = useState(1);
	const [password, setPassword] = useState("");
	const [token, setToken] = useState<string | null>(null);
	const [phase, setPhase] = useState<Phase>({ kind: "input" });
	const [copied, setCopied] = useState(false);
	const [copyFailed, setCopyFailed] = useState(false);
	const onToken = useCallback((t: string) => setToken(t), []);

	const busy = phase.kind === "encrypting" || phase.kind === "uploading";

	async function submit(e: FormEvent) {
		e.preventDefault();
		if (busy || token === null) return;
		if (!file) {
			setFileError("ファイルを選択してください。");
			return;
		}
		if (encryptedSize(file.size) > MAX_SIZE) {
			setFileError(`${formatBytes(MAX_SIZE)} 以下のファイルを選択してください。`);
			return;
		}
		setFileError("");

		try {
			const secret = generateSecret();
			const keys = await deriveKeys(secret);

			setPhase({ kind: "encrypting", ratio: 0 });
			const cipher = await encryptFile(keys.content, file, (ratio) =>
				setPhase({ kind: "encrypting", ratio }),
			);
			const meta = await encryptMeta(keys.meta, {
				name: file.name,
				type: file.type,
				size: file.size,
			});

			const { id, uploadUrl } = await createUpload({
				meta,
				size: cipher.size,
				expiresIn,
				maxDownloads,
				turnstileToken: token ?? "",
			});
			setPhase({ kind: "uploading", ratio: 0 });
			await putBlob(uploadUrl, cipher, (ratio) => setPhase({ kind: "uploading", ratio }));
			await completeUpload(id);

			const fragment = password
				? buildFragment({ kind: "password", wrapped: await wrapSecret(secret, password) })
				: buildFragment({ kind: "plain", secret });
			const url = `${window.location.origin}/d/${id}#${fragment}`;
			setPhase({ kind: "done", url });
		} catch (err) {
			setPhase({ kind: "failed", message: errorMessage(err) });
		}
	}

	async function copy(url: string) {
		try {
			await navigator.clipboard.writeText(url);
			setCopied(true);
		} catch {
			// ブラウザがクリップボードへの書き込みを許可しないときは、手でコピーしてもらう
			setCopyFailed(true);
		}
	}

	if (phase.kind === "done") {
		return (
			<>
				<Heading headingLevel={1} size={28}>URL を発行しました</Heading>
				<FormControlLabel
					label="受け取る人に送る URL"
					support="この URL を知っている人は誰でもダウンロードできます。受け取る人以外に見せないでください。"
					error={copyFailed ? "コピーできませんでした。URL の欄を選択してコピーしてください。" : ""}
				>
					<InputText readOnly value={phase.url} />
					<Button variant="outline" onClick={() => copy(phase.url)}>
						{copied ? (
							<CheckIcon className="dads-button__icon" size={18} aria-hidden />
						) : (
							<CopyIcon className="dads-button__icon" size={18} aria-hidden />
						)}
						{copied ? "コピーしました" : "URL をコピー"}
					</Button>
				</FormControlLabel>
				<p>
					<Link href="/">別のファイルを送る</Link>
				</p>
			</>
		);
	}

	return (
		<>
			<Heading headingLevel={1} size={28}>ファイルを送る</Heading>

			{phase.kind === "failed" && (
				<NotificationBanner closeButton={false} variant="error" heading="送信できませんでした" role="alert">
					{phase.message}
				</NotificationBanner>
			)}

			<form onSubmit={submit} noValidate>
				<FormControlLabel
					label="ファイル"
					requirement="required"
					support="ブラウザ内で暗号化してから送ります。サーバーはファイル名も中身も読めません。"
					error={fileError}
				>
					<div inert={busy}>
						<FileUpload
							dropAreaSize="none"
							onFilesChange={([selected]) => {
								setFile(selected ?? null);
								setFileError("");
							}}
						/>
					</div>
				</FormControlLabel>

				<FormControlLabel
					label="保存期間"
					support="期間を過ぎると、ダウンロードされていなくても削除します。"
				>
					<Select
						value={expiresIn}
						disabled={busy}
						onChange={(e) => setExpiresIn(Number(e.target.value))}
					>
						{EXPIRES_OPTIONS.map((o) => (
							<option key={o.value} value={o.value}>
								{o.label}
							</option>
						))}
					</Select>
				</FormControlLabel>

				<FormControlLabel label="ダウンロードできる回数" support="回数に達すると削除します。">
					<Select
						value={maxDownloads}
						disabled={busy}
						onChange={(e) => setMaxDownloads(Number(e.target.value))}
					>
						{DOWNLOAD_OPTIONS.map((n) => (
							<option key={n} value={n}>
								{n}回
							</option>
						))}
					</Select>
				</FormControlLabel>

				<FormControlLabel
					label="パスワード"
					requirement="optional"
					support="設定すると、URL が漏れてもパスワードを知らない人は開けません。パスワードは URL とは別の手段で伝えてください。"
				>
					<InputText
						type="password"
						autoComplete="new-password"
						value={password}
						disabled={busy}
						onChange={(e) => setPassword(e.target.value)}
					/>
				</FormControlLabel>

				<Turnstile onToken={onToken} />

				{phase.kind === "encrypting" && <Progress label="暗号化しています" ratio={phase.ratio} />}
				{phase.kind === "uploading" && <Progress label="送信しています" ratio={phase.ratio} />}

				<Button
					size="lg"
					variant="solid-fill"
					type="submit"
					disabled={busy || token === null}
				>
					暗号化して URL を発行
				</Button>
			</form>
		</>
	);
}
