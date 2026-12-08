import type { PrismaClient } from "@prisma/client";

export async function getOwnedProject(
  db: PrismaClient,
  userId: string,
  projectId: string
) {
  return db.project.findFirst({
    where: {
      id: projectId,
      ownerId: userId,
    },
  });
}

export async function getOwnedRequirement(
  db: PrismaClient,
  userId: string,
  requirementId: string
) {
  return db.requirement.findFirst({
    where: {
      id: requirementId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}

export async function getOwnedQuestion(
  db: PrismaClient,
  userId: string,
  questionId: string
) {
  return db.clarificationQuestion.findFirst({
    where: {
      id: questionId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}

export async function getOwnedAnswer(
  db: PrismaClient,
  userId: string,
  answerId: string
) {
  return db.answer.findFirst({
    where: {
      id: answerId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}

export async function getOwnedClientLink(
  db: PrismaClient,
  userId: string,
  linkId: string
) {
  return db.clientLink.findFirst({
    where: {
      id: linkId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}

export async function getOwnedBriefVersion(
  db: PrismaClient,
  userId: string,
  briefVersionId: string
) {
  return db.briefVersion.findFirst({
    where: {
      id: briefVersionId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}

export async function getOwnedNotification(
  db: PrismaClient,
  userId: string,
  notificationId: string
) {
  return db.notification.findFirst({
    where: {
      id: notificationId,
      recipientUserId: userId,
      project: { ownerId: userId },
    },
  });
}

export async function getOwnedDeliverable(
  db: PrismaClient,
  userId: string,
  deliverableId: string
) {
  return db.deliverable.findFirst({
    where: {
      id: deliverableId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}

export async function getOwnedItemDecision(
  db: PrismaClient,
  userId: string,
  decisionId: string
) {
  return db.itemDecision.findFirst({
    where: {
      id: decisionId,
      project: { ownerId: userId },
    },
    include: { project: true },
  });
}
