export function base10ToBase62(randomNumber: number) : string{
    let encodedNumber = "";

    const alphabet = process.env.ALPHABET || "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

    while (randomNumber > 0) {
        encodedNumber = alphabet.charAt(randomNumber % 62) + encodedNumber;
        randomNumber = Math.floor(randomNumber / 62);
    }

    return encodedNumber.padStart(7,'0');
}