const KIB = 1024

export const FORMAT = 1
export const MAX_MANIFEST_BYTES: number = 64 * KIB
export const MAX_PROMPT_BYTES: number = 256 * KIB
/** The `.pack` file and the tar archive inside it share this limit. */
export const MAX_PACK_BYTES: number = 10 * KIB * KIB
export const TOO_LARGE = "is larger than 10 MiB"
export const MAX_SLUG_CHARS = 64
export const MAX_VERSION_CHARS = 256
export const MAX_DESCRIPTION_CHARS = 280
