/** アプリ内蔵の路線ロゴ（APK の res/drawable から抽出した SVG） */
export function lineIconSrc(iconName?: string | null, railKind?: string | null) {
	if (iconName?.startsWith('lineicon_')) return `/icons/${iconName}.svg`;
	return railKind === 'JR'
		? '/icons/ic_lineicon_default_jr.svg'
		: '/icons/ic_lineicon_default_custom.svg';
}
