import { describe, expect, it } from "vitest";
import type { AssistantMessage, Message, ToolResultMessage, UserMessage } from "../src/types.js";
import { type ImageValidationLimits, sanitizeImages } from "../src/utils/image-validation.js";

// Helper to create a fake base64 image of approximately the given size in bytes
function createFakeImage(sizeBytes: number): string {
	// Base64 encoding increases size by ~33%, so we need fewer raw bytes
	const rawBytes = Math.floor(sizeBytes * 0.75);
	const buffer = Buffer.alloc(rawBytes, "x");
	return buffer.toString("base64");
}

// Helper to create a minimal valid AssistantMessage
function createAssistantMessage(text: string): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "test-model",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: Date.now(),
	};
}

// Helper to create a minimal valid ToolResultMessage
function createToolResultMessage(content: ToolResultMessage["content"]): ToolResultMessage {
	return {
		role: "toolResult",
		toolCallId: "test-id",
		toolName: "test-tool",
		content,
		isError: false,
		timestamp: Date.now(),
	};
}

describe("Image Validation", () => {
	const defaultLimits: ImageValidationLimits = {
		providerLabel: "Test",
		maxBytes: 5 * 1024 * 1024, // 5MB
	};

	it("should pass through messages without images", () => {
		const messages: Message[] = [
			{ role: "user", content: "Hello", timestamp: Date.now() },
			createAssistantMessage("Hi there"),
		];

		const result = sanitizeImages(messages, defaultLimits);
		expect(result.messages).toHaveLength(2);
		expect(result.note).toBeUndefined();
	});

	it("should pass through small images", () => {
		const smallImage = createFakeImage(1024); // 1KB
		const messages: Message[] = [
			{
				role: "user",
				content: [
					{ type: "text", text: "Check this" },
					{ type: "image", data: smallImage, mimeType: "image/png" },
				],
				timestamp: Date.now(),
			},
		];

		const result = sanitizeImages(messages, defaultLimits);
		expect(result.messages).toHaveLength(1);
		const userMsg = result.messages[0] as UserMessage;
		expect(Array.isArray(userMsg.content) && userMsg.content).toHaveLength(2);
		expect(result.note).toBeUndefined();
	});

	it("should remove oversized images and add note", () => {
		const largeImage = createFakeImage(10 * 1024 * 1024); // 10MB > 5MB limit
		const messages: Message[] = [
			{
				role: "user",
				content: [
					{ type: "text", text: "Check this" },
					{ type: "image", data: largeImage, mimeType: "image/png" },
				],
				timestamp: Date.now(),
			},
		];

		const result = sanitizeImages(messages, defaultLimits);
		expect(result.messages).toHaveLength(1);
		const userMsg = result.messages[0] as UserMessage;
		// Image should be removed, only text remains
		expect(Array.isArray(userMsg.content) && userMsg.content).toHaveLength(1);
		expect(result.note).toContain("Test note:");
		expect(result.note).toContain("1 image over size limit");
	});

	it("should remove message entirely if only content was the image", () => {
		const largeImage = createFakeImage(10 * 1024 * 1024); // 10MB
		const messages: Message[] = [
			{
				role: "user",
				content: [{ type: "image", data: largeImage, mimeType: "image/png" }],
				timestamp: Date.now(),
			},
		];

		const result = sanitizeImages(messages, defaultLimits);
		// Message with no content left should be removed
		expect(result.messages).toHaveLength(0);
		expect(result.note).toBeDefined();
	});

	it("should respect maxImages limit", () => {
		const smallImage = createFakeImage(1024);
		const content = Array(10)
			.fill(null)
			.map(() => ({ type: "image" as const, data: smallImage, mimeType: "image/png" }));

		const messages: Message[] = [
			{
				role: "user",
				content,
				timestamp: Date.now(),
			},
		];

		const limits: ImageValidationLimits = {
			providerLabel: "Test",
			maxImages: 5,
		};

		const result = sanitizeImages(messages, limits);
		const userMsg = result.messages[0] as UserMessage;
		expect(Array.isArray(userMsg.content) && userMsg.content).toHaveLength(5);
		expect(result.note).toContain("dropped to stay within 5 images");
	});

	it("should handle toolResult messages", () => {
		const largeImage = createFakeImage(10 * 1024 * 1024);
		const messages: Message[] = [
			createToolResultMessage([
				{ type: "text", text: "Result" },
				{ type: "image", data: largeImage, mimeType: "image/png" },
			]),
		];

		const result = sanitizeImages(messages, defaultLimits);
		expect(result.messages).toHaveLength(1);
		expect(result.note).toContain("1 image over size limit");
	});

	it("should not modify assistant messages", () => {
		// Assistant messages shouldn't have images removed (they're already sent)
		const messages: Message[] = [createAssistantMessage("Here is the image")];

		const result = sanitizeImages(messages, defaultLimits);
		expect(result.messages).toHaveLength(1);
		expect(result.note).toBeUndefined();
	});
});
