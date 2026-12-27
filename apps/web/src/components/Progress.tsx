import { ProgressIndicator } from "lav-react";

export function Progress({ label, ratio }: { label: string; ratio: number }) {
	return <ProgressIndicator shape="line" label={label} value={Math.round(ratio * 100)} announce />;
}
